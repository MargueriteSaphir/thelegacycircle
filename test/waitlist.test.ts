import { describe, expect, it } from 'vitest';
import type { Env, Store, Submission } from '../worker/types';
import { MAX_ATTEMPTS, backoffMinutes, handleSubmission, replayDue } from '../worker/waitlist';

const WAITLIST = 'seg-waitlist';
const env = {
  BASE_PATH: '/the-legacy-circle',
  FLODESK_API_KEY: 'key',
  FLODESK_SEGMENT_WAITLIST: WAITLIST,
  FLODESK_INTEREST_SEGMENTS: { gestion: 'seg-gestion', foi: 'seg-foi' },
  FLODESK_FIELD_WHY: 'pourquoi_circle',
  RESEND_API_KEY: 're', ALERT_FROM: 'alerte@example.com', ALERT_TO: 'dev@example.com',
} as unknown as Env;

function memoryStore(failInsert = false) {
  const rows = new Map<string, Submission & { synced_at?: string }>();
  const store: Store = {
    async insert(s) { if (failInsert) throw new Error('D1 en panne'); rows.set(s.id, { ...s }); },
    async markSynced(id, attempts, note, now) { Object.assign(rows.get(id)!, { status: 'synced', attempts, last_error: note, next_attempt_at: null, synced_at: now }); },
    async markFailed(id, attempts, error, next, dead) { Object.assign(rows.get(id)!, { status: dead ? 'dead' : 'failed', attempts, last_error: error, next_attempt_at: next }); },
    async due(now) { return [...rows.values()].filter((r) => ['pending', 'failed'].includes(r.status) && r.next_attempt_at && r.next_attempt_at <= now); },
    async insertEvent() {},
  };
  return { rows, store };
}

/** Faux réseau : Flodesk répond selon `flodesk`, Resend accepte tout. */
function network(flodesk: (body: any) => Response) {
  const calls = { flodesk: [] as any[], resend: [] as any[] };
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string);
    if (url.includes('resend.com')) { calls.resend.push(body); return new Response('{}'); }
    calls.flodesk.push(body);
    return flodesk(body);
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const valid = { first_name: ' Ada ', email: 'Ada@Example.com', why: 'Apprendre', interests: ['gestion', 'inconnu'], consent: true, elapsed: 5000 };
const ok = () => new Response('{}', { status: 200 });
const down = () => new Response('boom', { status: 500 });

describe('inscription à la liste d\'attente', () => {
  it('enregistre puis transmet à Flodesk, dans le bon segment', async () => {
    const { rows, store } = memoryStore();
    const net = network(ok);
    const out = await handleSubmission(valid, env, { store, fetch: net.fetchImpl });
    expect(out).toEqual({ ok: true });
    expect(net.calls.flodesk).toHaveLength(1);
    expect(net.calls.flodesk[0]).toMatchObject({
      email: 'ada@example.com', first_name: 'Ada',
      segment_ids: [WAITLIST, 'seg-gestion'], custom_fields: { pourquoi_circle: 'Apprendre' },
    });
    expect([...rows.values()][0]).toMatchObject({ status: 'synced', attempts: 1 });
    expect(net.calls.resend).toHaveLength(0);
  });

  it('refuse une adresse erronée, un prénom vide ou un consentement manquant', async () => {
    const { rows, store } = memoryStore();
    const net = network(ok);
    for (const email of ['ada@example', 'ada example.com', 'ada@@example.com', 'ada@exa mple.com', 'ada@example..com']) {
      const out = await handleSubmission({ ...valid, email }, env, { store, fetch: net.fetchImpl });
      expect(out, email).toMatchObject({ ok: false, status: 422, fields: { email: expect.any(String) } });
    }
    const out = await handleSubmission({ ...valid, first_name: '', consent: false }, env, { store, fetch: net.fetchImpl });
    expect(out).toMatchObject({ ok: false, fields: { first_name: expect.any(String), consent: expect.any(String) } });
    expect(rows.size).toBe(0);
    expect(net.calls.flodesk).toHaveLength(0);
  });

  it('ignore en silence les robots (champ piège ou envoi instantané)', async () => {
    const { rows, store } = memoryStore();
    const net = network(ok);
    expect(await handleSubmission({ ...valid, website: 'http://spam' }, env, { store, fetch: net.fetchImpl })).toMatchObject({ ok: true, ignored: true });
    expect(await handleSubmission({ ...valid, elapsed: 200 }, env, { store, fetch: net.fetchImpl })).toMatchObject({ ok: true, ignored: true });
    expect(rows.size).toBe(0);
    expect(net.calls.flodesk).toHaveLength(0);
  });

  it('conserve l\'inscription et alerte si Flodesk échoue, puis la rejoue', async () => {
    const { rows, store } = memoryStore();
    let up = false;
    const net = network(() => (up ? ok() : down()));
    const t0 = new Date('2026-01-01T10:00:00Z');
    const pending: Promise<unknown>[] = [];
    const out = await handleSubmission(valid, env, { store, fetch: net.fetchImpl, now: () => t0, waitUntil: (p) => pending.push(p) });
    await Promise.all(pending);
    expect(out).toEqual({ ok: true }); // la visiteuse n'est pas pénalisée
    const row = [...rows.values()][0];
    expect(row).toMatchObject({ status: 'failed', attempts: 1 });
    expect(net.calls.resend).toHaveLength(1);
    expect(net.calls.resend[0].text).toContain('ada@example.com');

    // Trop tôt : rien à rejouer.
    expect(await replayDue(env, { store, fetch: net.fetchImpl, now: () => new Date(t0.getTime() + 60_000) })).toMatchObject({ due: 0 });
    up = true;
    expect(await replayDue(env, { store, fetch: net.fetchImpl, now: () => new Date(t0.getTime() + 6 * 60_000) })).toEqual({ due: 1, synced: 1, failed: 0 });
    expect(row).toMatchObject({ status: 'synced', attempts: 2, next_attempt_at: null });
  });

  it('abandonne après le nombre maximal d\'essais, avec une alerte', async () => {
    const { rows, store } = memoryStore();
    const net = network(down);
    let now = new Date('2026-01-01T10:00:00Z');
    await handleSubmission(valid, env, { store, fetch: net.fetchImpl, now: () => now });
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      now = new Date(now.getTime() + 7 * 3600_000);
      await replayDue(env, { store, fetch: net.fetchImpl, now: () => now });
    }
    expect([...rows.values()][0]).toMatchObject({ status: 'dead', attempts: MAX_ATTEMPTS, next_attempt_at: null });
    expect(net.calls.resend.at(-1).subject).toContain('abandonnée');
  });

  it('inscrit quand même si Flodesk refuse le champ personnalisé', async () => {
    const { rows, store } = memoryStore();
    const net = network((body) => (body.custom_fields ? new Response('unknown field', { status: 400 }) : ok()));
    const out = await handleSubmission(valid, env, { store, fetch: net.fetchImpl });
    expect(out).toEqual({ ok: true });
    expect(net.calls.flodesk).toHaveLength(2);
    expect(net.calls.flodesk[1].custom_fields).toBeUndefined();
    expect([...rows.values()][0]).toMatchObject({ status: 'synced', why: 'Apprendre' });
  });

  it('transmet à Flodesk même si le journal est en panne', async () => {
    const { store } = memoryStore(true);
    const net = network(ok);
    const pending: Promise<unknown>[] = [];
    expect(await handleSubmission(valid, env, { store, fetch: net.fetchImpl, waitUntil: (p) => pending.push(p) })).toEqual({ ok: true });
    await Promise.all(pending);
    expect(net.calls.resend).toHaveLength(1);
  });

  it('signale l\'erreur et envoie les données par e-mail si tout est en panne', async () => {
    const { store } = memoryStore(true);
    const net = network(down);
    const out = await handleSubmission(valid, env, { store, fetch: net.fetchImpl });
    expect(out).toMatchObject({ ok: false, status: 503 });
    expect(net.calls.resend[0].text).toContain('ada@example.com');
  });

  it('espace les essais de plus en plus, sans dépasser 6 heures', () => {
    expect([1, 2, 3, 4, 9].map(backoffMinutes)).toEqual([5, 10, 20, 40, 360]);
  });
});
