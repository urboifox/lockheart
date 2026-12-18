import { Hono } from 'hono';
import { forgotSchema, loginSchema, resetSchema, signupSchema } from '@lockheart/shared';
import type { Deps, HonoEnv, UserRow } from '../context';
import { ApiError, body, clientIp, rateLimit, requireAuth, toMe } from '../http';
import { resetCodeEmail } from '../mail';
import {
  burnPasswordCheck,
  hashPassword,
  newResetCode,
  newSessionToken,
  sha256,
  verifyPassword,
} from '../security';

const MIN = 60_000;
const RESET_TTL_MIN = 15;
const RESET_MAX_TRIES = 5;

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
      INSERT INTO users (email, password_hash, display_name)
      VALUES (${input.email}, ${hash}, ${input.displayName?.trim() || null})
      ON CONFLICT (email) DO NOTHING
      RETURNING id, email, display_name, couple_id`;
    const user = rows[0];
    if (!user) throw new ApiError(409, 'email_taken');
    const token = await createSession(user.id);
    return c.json({ token, user: toMe(user, false) }, 201);
  });

  app.post('/login', async (c) => {
    const ip = clientIp(c, deps.env.TRUST_PROXY);
    rateLimit(deps, c, `login-ip:${ip}`, 30, 15 * MIN);
    const input = await body(c, loginSchema);
    rateLimit(deps, c, `login:${input.email}`, 10, 15 * MIN);
    const [user] = await sql<(UserRow & { password_hash: string })[]>`
      SELECT id, email, display_name, couple_id, password_hash FROM users WHERE email = ${input.email}`;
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

  /** Always answers the same way, whether or not the email exists. */
  app.post('/forgot', async (c) => {
    const ip = clientIp(c, deps.env.TRUST_PROXY);
    rateLimit(deps, c, `forgot-ip:${ip}`, 20, 60 * MIN);
    const input = await body(c, forgotSchema);
    rateLimit(deps, c, `forgot:${input.email}`, 5, 60 * MIN);

    const [user] = await sql<{ id: string }[]>`SELECT id FROM users WHERE email = ${input.email}`;
    if (user) {
      const code = newResetCode();
      await sql.begin(async (tx) => {
        // Only the newest code is valid.
        await tx`UPDATE password_resets SET used_at = now() WHERE user_id = ${user.id} AND used_at IS NULL`;
        await tx`
          INSERT INTO password_resets (user_id, code_hash, expires_at)
          VALUES (${user.id}, ${sha256(`${user.id}:${code}`)}, now() + make_interval(mins => ${RESET_TTL_MIN}))`;
      });
      // Don't make the response slower (and so distinguishable) for real accounts: send in the background.
      deps.mailer
        .send({ to: input.email, ...resetCodeEmail(code) })
        .catch((err) => console.error('[mail] failed to send reset code', err));
    }
    return c.json({ ok: true, message: 'If that email has an account, a code is on its way.' });
  });

  app.post('/reset', async (c) => {
    const ip = clientIp(c, deps.env.TRUST_PROXY);
    rateLimit(deps, c, `reset-ip:${ip}`, 20, 15 * MIN);
    const input = await body(c, resetSchema);
    rateLimit(deps, c, `reset:${input.email}`, 10, 15 * MIN);

    const result = await sql.begin(async (tx) => {
      const [row] = await tx<{ id: string; user_id: string; code_hash: string; attempts: number }[]>`
        SELECT pr.id, pr.user_id, pr.code_hash, pr.attempts
        FROM password_resets pr JOIN users u ON u.id = pr.user_id
        WHERE u.email = ${input.email} AND pr.used_at IS NULL AND pr.expires_at > now()
        ORDER BY pr.created_at DESC LIMIT 1
        FOR UPDATE OF pr`;
      if (!row || row.attempts >= RESET_MAX_TRIES) return null;
      if (sha256(`${row.user_id}:${input.code}`) !== row.code_hash) {
        await tx`UPDATE password_resets SET attempts = attempts + 1 WHERE id = ${row.id}`;
        return null;
      }
      await tx`UPDATE password_resets SET used_at = now() WHERE id = ${row.id}`;
      await tx`UPDATE users SET password_hash = ${await hashPassword(input.password)} WHERE id = ${row.user_id}`;
      // Sign out everywhere; the caller gets a fresh session below.
      await tx`DELETE FROM sessions WHERE user_id = ${row.user_id}`;
      return row.user_id;
    });
    if (!result) throw new ApiError(400, 'invalid_or_expired_code');

    const [user] = await sql<UserRow[]>`SELECT id, email, display_name, couple_id FROM users WHERE id = ${result}`;
    const token = await createSession(result);
    return c.json({ token, user: toMe(user!, await isPaired(user!.couple_id)) });
  });

  return app;
}
