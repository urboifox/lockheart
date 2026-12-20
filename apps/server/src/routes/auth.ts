import { Hono } from 'hono';
import { forgotSchema, loginSchema, resetSchema, signupSchema } from '@lockheart/shared';
import type { Deps, HonoEnv, UserRow } from '../context';
import { sendCode, useCode } from '../email-codes';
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

  /** By username or confirmed email; a username never has an @. */
  async function findUser(who: string) {
    const [user] = await sql<(UserRow & { password_hash: string })[]>`
      SELECT id, username, email, display_name, couple_id, password_hash,
        (SELECT email FROM email_codes WHERE user_id = users.id AND purpose = 'verify') AS email_pending
      FROM users WHERE ${who.includes('@') ? sql`email = ${who}` : sql`username = ${who}`}`;
    return user;
  }

  app.post('/signup', async (c) => {
    const ip = clientIp(c, deps.env.TRUST_PROXY);
    rateLimit(deps, c, `signup:${ip}`, 10, 60 * MIN);
    const input = await body(c, signupSchema);
    if (input.email && (await findUser(input.email))) throw new ApiError(409, 'email_taken');
    const hash = await hashPassword(input.password);
    const rows = await sql<UserRow[]>`
      INSERT INTO users (username, password_hash, display_name)
      VALUES (${input.username}, ${hash}, ${input.displayName?.trim() || null})
      ON CONFLICT (username) DO NOTHING
      RETURNING id, username, email, NULL AS email_pending, display_name, couple_id`;
    const user = rows[0];
    if (!user) throw new ApiError(409, 'username_taken');
    if (input.email) {
      // The account is there either way; they can ask for another code in the app.
      await sendCode(deps, user, 'verify', input.email).catch((err) => console.error('[email] sign-up code', err));
      user.email_pending = input.email;
    }
    const token = await createSession(user.id);
    return c.json({ token, user: toMe(user, false) }, 201);
  });

  /** One phone per person: signing in here signs the other one out. */
  app.post('/login', async (c) => {
    const ip = clientIp(c, deps.env.TRUST_PROXY);
    rateLimit(deps, c, `login-ip:${ip}`, 30, 15 * MIN);
    const input = await body(c, loginSchema);
    rateLimit(deps, c, `login:${input.username}`, 10, 15 * MIN);
    const user = await findUser(input.username);
    if (!user) {
      await burnPasswordCheck(input.password);
      throw new ApiError(401, 'invalid_credentials');
    }
    if (!(await verifyPassword(user.password_hash, input.password))) {
      throw new ApiError(401, 'invalid_credentials');
    }
    await sql`DELETE FROM sessions WHERE user_id = ${user.id}`;
    const token = await createSession(user.id);
    return c.json({ token, user: toMe(user, await isPaired(user.couple_id)) });
  });

  /** Always the same answer, at once: it doesn't tell whether the account exists or has an email. */
  app.post('/forgot', async (c) => {
    const ip = clientIp(c, deps.env.TRUST_PROXY);
    rateLimit(deps, c, `forgot-ip:${ip}`, 20, 60 * MIN);
    const { username } = await body(c, forgotSchema);
    rateLimit(deps, c, `forgot:${username}`, 5, 60 * MIN);
    void (async () => {
      const user = await findUser(username);
      if (user?.email) await sendCode(deps, user, 'reset', user.email);
    })().catch((err) => console.error('[email] reset code', err));
    return c.json({ ok: true });
  });

  /** A new password with the emailed code. Signs out everywhere else and signs in here. */
  app.post('/reset', async (c) => {
    const ip = clientIp(c, deps.env.TRUST_PROXY);
    rateLimit(deps, c, `reset-ip:${ip}`, 30, 15 * MIN);
    const input = await body(c, resetSchema);
    rateLimit(deps, c, `reset:${input.username}`, 10, 15 * MIN);
    const user = await findUser(input.username);
    const email = user ? await useCode(deps, user.id, 'reset', input.code) : null;
    if (!user || !email || email !== user.email) throw new ApiError(400, 'wrong_code');
    const hash = await hashPassword(input.password);
    await sql.begin(async (tx) => {
      await tx`UPDATE users SET password_hash = ${hash} WHERE id = ${user.id}`;
      await tx`DELETE FROM sessions WHERE user_id = ${user.id}`;
    });
    const token = await createSession(user.id);
    return c.json({ token, user: toMe(user, await isPaired(user.couple_id)) });
  });

  app.post('/logout', requireAuth(deps), async (c) => {
    await sql`DELETE FROM sessions WHERE id = ${c.get('sessionId')}`;
    return c.json({ ok: true });
  });

  return app;
}
