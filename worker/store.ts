import type { Store, Submission, TrackedEvent } from './types';

/** Stockage D1 : le journal durable des inscriptions. */
export function d1Store(db: D1Database): Store {
  return {
    async insert(s) {
      await db
        .prepare(
          `INSERT INTO waitlist_submissions
           (id, created_at, first_name, email, why, interests, consent_at, utm, status, attempts, next_attempt_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          s.id, s.created_at, s.first_name, s.email, s.why, JSON.stringify(s.interests),
          s.consent_at, s.utm ? JSON.stringify(s.utm) : null, s.status, s.attempts, s.next_attempt_at,
        )
        .run();
    },
    async markSynced(id, attempts, note, now) {
      await db
        .prepare(
          `UPDATE waitlist_submissions
           SET status = 'synced', attempts = ?, last_error = ?, next_attempt_at = NULL, synced_at = ? WHERE id = ?`,
        )
        .bind(attempts, note, now, id)
        .run();
    },
    async markFailed(id, attempts, error, nextAttemptAt, dead) {
      await db
        .prepare(
          `UPDATE waitlist_submissions
           SET status = ?, attempts = ?, last_error = ?, next_attempt_at = ? WHERE id = ?`,
        )
        .bind(dead ? 'dead' : 'failed', attempts, error, nextAttemptAt, id)
        .run();
    },
    async due(now, limit) {
      const { results } = await db
        .prepare(
          `SELECT * FROM waitlist_submissions
           WHERE status IN ('pending', 'failed') AND next_attempt_at IS NOT NULL AND next_attempt_at <= ?
           ORDER BY created_at LIMIT ?`,
        )
        .bind(now, limit)
        .all<Record<string, unknown>>();
      return results.map((r) => ({
        ...(r as unknown as Submission),
        interests: JSON.parse((r.interests as string) || '[]'),
        utm: r.utm ? JSON.parse(r.utm as string) : null,
      }));
    },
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
