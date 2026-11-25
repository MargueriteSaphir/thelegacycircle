import type { Env, Submission } from './types';

export type SyncResult = { ok: true; note: string | null } | { ok: false; error: string };

const USER_AGENT = 'The Legacy Circle (margueritesaphir.com)';

/**
 * Crée ou met à jour l'abonnée dans Flodesk et l'ajoute au segment de la liste d'attente
 * (plus les segments de ses centres d'intérêt). L'appel est un « upsert » : une personne déjà
 * présente dans Flodesk est ajoutée aux segments et voit ses champs mis à jour.
 */
export async function syncToFlodesk(env: Env, s: Submission, fetchImpl: typeof fetch = fetch): Promise<SyncResult> {
  if (!env.FLODESK_API_KEY) return { ok: false, error: 'FLODESK_API_KEY manquante' };
  if (!env.FLODESK_SEGMENT_WAITLIST) return { ok: false, error: 'FLODESK_SEGMENT_WAITLIST manquant' };

  const segmentIds = [
    env.FLODESK_SEGMENT_WAITLIST,
    ...s.interests.map((k) => env.FLODESK_INTEREST_SEGMENTS?.[k]).filter((id): id is string => Boolean(id)),
  ];
  const base: Record<string, unknown> = {
    email: s.email,
    first_name: s.first_name,
    segment_ids: [...new Set(segmentIds)],
    optin_timestamp: s.consent_at,
  };
  const withWhy = env.FLODESK_FIELD_WHY && s.why ? { ...base, custom_fields: { [env.FLODESK_FIELD_WHY]: s.why } } : null;

  const post = async (body: unknown) => {
    try {
      const res = await fetchImpl(`${env.FLODESK_API_BASE || 'https://api.flodesk.com/v1'}/subscribers`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': USER_AGENT,
          Authorization: `Basic ${btoa(`${env.FLODESK_API_KEY}:`)}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) return { ok: true as const, status: res.status, text: '' };
      return { ok: false as const, status: res.status, text: (await res.text()).slice(0, 300) };
    } catch (err) {
      return { ok: false as const, status: 0, text: err instanceof Error ? err.message : String(err) };
    }
  };

  let res = await post(withWhy ?? base);
  let note: string | null = null;
  // Si Flodesk refuse le champ personnalisé (champ pas encore créé, clé erronée), l'inscription
  // passe quand même : la réponse libre reste conservée dans notre journal.
  if (!res.ok && res.status === 400 && withWhy) {
    const retry = await post(base);
    if (retry.ok) {
      note = `Champ personnalisé « ${env.FLODESK_FIELD_WHY} » refusé par Flodesk (${res.text}) : inscrite sans ce champ.`;
      res = retry;
    }
  }
  if (res.ok) return { ok: true, note };
  return { ok: false, error: `Flodesk ${res.status || 'injoignable'} : ${res.text}` };
}
