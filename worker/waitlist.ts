import { sendAlert } from './alert';
import { syncToFlodesk } from './flodesk';
import type { Env, Store, Submission } from './types';

export const MAX_ATTEMPTS = 10;
const EMAIL_RE = /^[^\s@<>(),;:"]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/i;
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];

export interface Deps {
  store: Store;
  fetch?: typeof fetch;
  now?: () => Date;
  waitUntil?: (p: Promise<unknown>) => void;
}

export type Outcome =
  | { ok: true; ignored?: boolean }
  | { ok: false; status: number; code: string; fields?: Record<string, string> };

const clean = (v: unknown, max: number) =>
  typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, max) : '';

/** Délai avant la prochaine tentative : 5, 10, 20, 40 min… plafonné à 6 h. */
export function backoffMinutes(attempts: number): number {
  return Math.min(5 * 2 ** Math.max(0, attempts - 1), 360);
}

export function validate(input: Record<string, unknown>, env: Env) {
  const fields: Record<string, string> = {};
  const first_name = clean(input.first_name, 80);
  const email = clean(input.email, 254).toLowerCase();
  const why = clean(input.why, 1000);
  if (!first_name) fields.first_name = 'Indique ton prénom.';
  if (!email) fields.email = 'Indique ton adresse e-mail.';
  else if (!EMAIL_RE.test(email) || email.includes('..')) fields.email = "Cette adresse e-mail ne semble pas valide. Vérifie qu'il n'y a pas de faute de frappe.";
  if (!(input.consent === true || input.consent === 'on' || input.consent === 'true'))
    fields.consent = 'Coche la case pour recevoir les e-mails du Circle.';

  const rawInterests = Array.isArray(input.interests) ? input.interests : input.interests ? [input.interests] : [];
  const known = Object.keys(env.FLODESK_INTEREST_SEGMENTS ?? {});
  const interests = [...new Set(rawInterests.filter((k): k is string => typeof k === 'string' && known.includes(k)))];

  let utm: Record<string, string> | null = null;
  if (input.utm && typeof input.utm === 'object') {
    for (const k of UTM_KEYS) {
      const v = clean((input.utm as Record<string, unknown>)[k], 120);
      if (v) (utm ??= {})[k] = v;
    }
  }
  return { fields, value: { first_name, email, why: why || null, interests, utm } };
}

/** Traite une soumission : journal D1 d'abord, puis Flodesk ; alerte si l'un des deux échoue. */
export async function handleSubmission(input: Record<string, unknown>, env: Env, deps: Deps): Promise<Outcome> {
  const now = (deps.now ?? (() => new Date()))();
  const background = deps.waitUntil ?? ((p) => void p.catch(() => {}));

  // Piège à robots : un champ invisible rempli, ou un envoi instantané. On répond « ok » sans rien enregistrer.
  if (clean(input.website, 200)) return { ok: true, ignored: true };
  const elapsed = Number(input.elapsed);
  if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < 1500) return { ok: true, ignored: true };

  const { fields, value } = validate(input, env);
  if (Object.keys(fields).length) return { ok: false, status: 422, code: 'invalid', fields };

  const s: Submission = {
    id: crypto.randomUUID(),
    created_at: now.toISOString(),
    consent_at: now.toISOString(),
    ...value,
    status: 'pending',
    attempts: 0,
    last_error: null,
    // Si la requête s'interrompt avant la fin, la tâche planifiée reprendra cette ligne.
    next_attempt_at: new Date(now.getTime() + 2 * 60_000).toISOString(),
  };

  let stored = true;
  let storeError = '';
  try {
    await deps.store.insert(s);
  } catch (err) {
    stored = false;
    storeError = err instanceof Error ? err.message : String(err);
  }

  const result = await syncToFlodesk(env, s, deps.fetch);
  const who = [`Prénom : ${s.first_name}`, `E-mail : ${s.email}`, `Centres d'intérêt : ${s.interests.join(', ') || '—'}`, `Réponse libre : ${s.why ?? '—'}`];

  if (result.ok) {
    if (stored) {
      await deps.store.markSynced(s.id, 1, result.note, now.toISOString()).catch(() => {});
    } else {
      background(sendAlert(env, 'Journal indisponible (inscription bien transmise à Flodesk)', [`Erreur de stockage : ${storeError}`, ...who], deps.fetch));
    }
    if (result.note) background(sendAlert(env, 'Inscription transmise sans la réponse libre', [result.note, ...who], deps.fetch));
    return { ok: true };
  }

  if (stored) {
    const next = new Date(now.getTime() + backoffMinutes(1) * 60_000).toISOString();
    await deps.store.markFailed(s.id, 1, result.error, next, false).catch(() => {});
    background(
      sendAlert(env, 'Envoi vers Flodesk en échec (inscription conservée, nouvel essai automatique)', [result.error, ...who, `Identifiant : ${s.id}`], deps.fetch),
    );
    return { ok: true };
  }

  // Ni journal ni Flodesk : l'e-mail d'alerte devient la seule trace, on l'attend avant de répondre.
  await sendAlert(env, 'INSCRIPTION À SAISIR À LA MAIN (journal et Flodesk indisponibles)', [`Stockage : ${storeError}`, result.error, ...who], deps.fetch);
  return { ok: false, status: 503, code: 'unavailable' };
}

/** Rejoue les inscriptions en attente ou en échec (tâche planifiée toutes les 5 minutes). */
export async function replayDue(env: Env, deps: Deps, limit = 25) {
  const now = (deps.now ?? (() => new Date()))();
  const due = await deps.store.due(now.toISOString(), limit);
  let synced = 0;
  let failed = 0;
  for (const s of due) {
    const attempts = s.attempts + 1;
    const result = await syncToFlodesk(env, s, deps.fetch);
    if (result.ok) {
      await deps.store.markSynced(s.id, attempts, result.note, now.toISOString());
      synced++;
      continue;
    }
    failed++;
    const dead = attempts >= MAX_ATTEMPTS;
    const next = dead ? null : new Date(now.getTime() + backoffMinutes(attempts) * 60_000).toISOString();
    await deps.store.markFailed(s.id, attempts, result.error, next, dead);
    if (dead) {
      await sendAlert(
        env,
        `Inscription abandonnée après ${attempts} essais : à ajouter à la main dans Flodesk`,
        [result.error, `Prénom : ${s.first_name}`, `E-mail : ${s.email}`, `Identifiant : ${s.id}`],
        deps.fetch,
      );
    }
  }
  return { due: due.length, synced, failed };
}
