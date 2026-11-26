export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  BASE_PATH: string;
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
  insertEvent(e: TrackedEvent, now: string): Promise<void>;
}
