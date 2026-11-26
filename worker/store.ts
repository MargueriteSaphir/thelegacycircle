import type { Store, TrackedEvent } from './types';

/** Stockage D1 de la mesure d'audience. */
export function d1Store(db: D1Database): Store {
  return {
    async insertEvent(e: TrackedEvent, now) {
      await db
        .prepare(
          `INSERT INTO events (ts, name, detail, path, sid, referrer, utm_source, utm_medium, utm_campaign, utm_content)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          now, e.name, e.detail, e.path, e.sid, e.referrer,
          e.utm.utm_source ?? null, e.utm.utm_medium ?? null, e.utm.utm_campaign ?? null, e.utm.utm_content ?? null,
        )
        .run();
    },
  };
}
