import type { Env as AppEnv } from './env';
import type { Sql } from './db';
import type { Mailer } from './mail';
import type { Pusher } from './push';
import type { RateLimiter } from './rateLimit';
import type { Storage } from './storage';

export type Deps = {
  env: AppEnv;
  sql: Sql;
  storage: Storage;
  mailer: Mailer;
  pusher: Pusher;
  limiter: RateLimiter;
};

export type UserRow = {
  id: string;
  email: string;
  display_name: string | null;
  couple_id: string | null;
  last_lat: number | null;
  last_lng: number | null;
  location_updated_at: Date | null;
};

export type HonoEnv = {
  Variables: {
    user: UserRow;
    sessionId: string;
  };
};
