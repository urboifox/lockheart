import { Hono } from 'hono';
import { loginSchema, signupSchema } from '@lockheart/shared';
import type { Deps, HonoEnv, UserRow } from '../context';
import { ApiError, body, clientIp, rateLimit, requireAuth, toMe } from '../http';
import { burnPasswordCheck, hashPassword, newSessionToken, sha256, verifyPassword } from '../security';

const MIN = 60_000;

export function authRoutes(deps: Deps) {
  const { sql } = deps;
  const app = new Hono<HonoEnv>();

  async function createSession(userId: string): Promise<string> {
    const token = newSessionToken();
    await sql`INSERT INTO sessions (user_id, token_hash) VALUES (${userId}, ${sha256(token)})`;
    return token;
  }

  async function isPaired(coupleId: string | null): Promise<boolean> {
    if (!coupleId) return false;
    const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM users WHERE couple_id = ${coupleId}`;
    return (r?.n ?? 0) >= 2;
  }

  app.post('/signup', async (c) => {
    const ip = clientIp(c, deps.env.TRUST_PROXY);
    rateLimit(deps, c, `signup:${ip}`, 10, 60 * MIN);
    const input = await body(c, signupSchema);
    const hash = await hashPassword(input.password);
    const rows = await sql<UserRow[]>`
      INSERT INTO users (username, password_hash, display_name)
      VALUES (${input.username}, ${hash}, ${input.displayName?.trim() || null})
      ON CONFLICT (username) DO NOTHING
      RETURNING id, username, display_name, couple_id`;
    const user = rows[0];
    if (!user) throw new ApiError(409, 'username_taken');
    const token = await createSession(user.id);
    return c.json({ token, user: toMe(user, false) }, 201);
  });

  app.post('/login', async (c) => {
    const ip = clientIp(c, deps.env.TRUST_PROXY);
    rateLimit(deps, c, `login-ip:${ip}`, 30, 15 * MIN);
    const input = await body(c, loginSchema);
    rateLimit(deps, c, `login:${input.username}`, 10, 15 * MIN);
    const [user] = await sql<(UserRow & { password_hash: string })[]>`
      SELECT id, username, display_name, couple_id, password_hash FROM users WHERE username = ${input.username}`;
    if (!user) {
      await burnPasswordCheck(input.password);
      throw new ApiError(401, 'invalid_credentials');
    }
    if (!(await verifyPassword(user.password_hash, input.password))) {
      throw new ApiError(401, 'invalid_credentials');
    }
    const token = await createSession(user.id);
    return c.json({ token, user: toMe(user, await isPaired(user.couple_id)) });
  });

  app.post('/logout', requireAuth(deps), async (c) => {
    await sql`DELETE FROM sessions WHERE id = ${c.get('sessionId')}`;
    return c.json({ ok: true });
  });

  return app;
}
