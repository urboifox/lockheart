import type { Env as AppEnv } from './env';
import type { Sql } from './db';
import type { Mailer } from './mailer';
import type { Pusher } from './push';
import type { RateLimiter } from './rateLimit';
import type { Storage } from './storage';

export type Deps = {
  env: AppEnv;
  sql: Sql;
  storage: Storage;
  pusher: Pusher;
  mailer: Mailer;
  limiter: RateLimiter;
  /** How long a phone gets to say that a message arrived before it's asked. Tests make it short. */
  askArrivedAfterMs?: number;
};

export type UserRow = {
  id: string;
  username: string;
  email: string | null;
  email_pending: string | null;
  display_name: string | null;
  couple_id: string | null;
  last_lat: number | null;
  last_lng: number | null;
  location_updated_at: Date | null;
  chat_read_at: Date | null;
};

export type HonoEnv = {
  Variables: {
    user: UserRow;
    sessionId: string;
  };
};
