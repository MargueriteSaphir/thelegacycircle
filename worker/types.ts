export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  BASE_PATH: string;
  FLODESK_API_KEY?: string;
  /** Surchargé uniquement en test / développement local. */
  FLODESK_API_BASE?: string;
  FLODESK_SEGMENT_WAITLIST: string;
  FLODESK_INTEREST_SEGMENTS: Record<string, string>;
  FLODESK_FIELD_WHY?: string;
  RESEND_API_KEY?: string;
  ALERT_FROM?: string;
  ALERT_TO?: string;
}

export type Status = 'pending' | 'synced' | 'failed' | 'dead';

export interface Submission {
  id: string;
  created_at: string;
  first_name: string;
  email: string;
  why: string | null;
  interests: string[];
  consent_at: string;
  utm: Record<string, string> | null;
  status: Status;
  attempts: number;
  last_error: string | null;
  next_attempt_at: string | null;
}

export interface TrackedEvent {
  name: string;
  detail: string | null;
  path: string | null;
  sid: string | null;
  referrer: string | null;
  utm: Record<string, string>;
}

export interface Store {
  insert(s: Submission): Promise<void>;
  markSynced(id: string, attempts: number, note: string | null, now: string): Promise<void>;
  markFailed(id: string, attempts: number, error: string, nextAttemptAt: string | null, dead: boolean): Promise<void>;
  due(now: string, limit: number): Promise<Submission[]>;
  insertEvent(e: TrackedEvent, now: string): Promise<void>;
}
