import type { Context, MiddlewareHandler } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';
import { HTTPException } from 'hono/http-exception';
import type { z } from 'zod';
import type { Deps, HonoEnv, UserRow } from './context';
import { sha256 } from './security';

export class ApiError extends HTTPException {
  constructor(status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 422 | 429 | 503, code: string, details?: unknown) {
    super(status, { res: Response.json({ error: code, ...(details ? { details } : {}) }, { status }) });
  }
}

/** Parse a JSON body with a zod schema, or throw a 400 with the issues. */
export async function body<S extends z.ZodType>(c: Context, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new ApiError(400, 'invalid_json');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new ApiError(400, 'validation_failed', parsed.error.issues);
  return parsed.data;
}

export function clientIp(c: Context, trustProxy: boolean): string {
  if (trustProxy) {
    const xff = c.req.header('x-forwarded-for');
    if (xff) return xff.split(',')[0]!.trim();
  }
  try {
    return getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

export function rateLimit(deps: Deps, c: Context, key: string, limit: number, windowMs: number) {
  const wait = deps.limiter.hit(key, limit, windowMs);
  if (wait > 0) {
    c.header('Retry-After', String(wait));
    throw new ApiError(429, 'rate_limited', { retryAfterSeconds: wait });
  }
}

export function requireAuth(deps: Deps): MiddlewareHandler<HonoEnv> {
  return async (c, next) => {
    const header = c.req.header('authorization') ?? '';
    const m = /^Bearer\s+(\S+)$/i.exec(header);
    if (!m) throw new ApiError(401, 'unauthorized');
    const rows = await deps.sql<(UserRow & { session_id: string; last_used_at: Date })[]>`
      SELECT u.id, u.username, u.email, u.display_name, u.couple_id, u.last_lat, u.last_lng, u.location_updated_at, u.chat_read_at,
             (SELECT email FROM email_codes WHERE user_id = u.id AND purpose = 'verify') AS email_pending,
             s.id AS session_id, s.last_used_at
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ${sha256(m[1]!)}`;
    const row = rows[0];
    if (!row) throw new ApiError(401, 'unauthorized');
    if (Date.now() - row.last_used_at.getTime() > 5 * 60_000) {
      await deps.sql`UPDATE sessions SET last_used_at = now() WHERE id = ${row.session_id}`;
    }
    const { session_id, last_used_at: _, ...user } = row;
    c.set('user', user);
    c.set('sessionId', session_id);
    await next();
  };
}

export const toMe = (u: Pick<UserRow, 'id' | 'username' | 'email' | 'email_pending' | 'display_name' | 'couple_id'>, paired: boolean) => ({
  id: u.id,
  username: u.username,
  email: u.email,
  emailPending: u.email_pending,
  displayName: u.display_name,
  coupleId: u.couple_id,
  paired,
});
