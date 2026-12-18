import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeTestApp, type TestCtx } from './helpers';

let t: TestCtx;
beforeAll(async () => {
  t = await makeTestApp();
});
afterAll(() => t.close());

describe('signup', () => {
  it('creates an account and returns a session token', async () => {
    const email = t.uniqueEmail();
    const r = await t.req('POST', '/auth/signup', { json: { email: email.toUpperCase(), password: 'longenough' } });
    expect(r.status).toBe(201);
    expect(r.data.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(r.data.user).toMatchObject({ email, displayName: null, coupleId: null, paired: false });

    const me = await t.req('GET', '/me', { token: r.data.token });
    expect(me.status).toBe(200);
    expect(me.data.email).toBe(email);
  });

  it('stores only a hash of the session token, and an argon2id password hash', async () => {
    const { token, user } = await t.signup();
    const [s] = await t.sql`SELECT token_hash FROM sessions WHERE user_id = ${user.id}`;
    expect(s!.token_hash).not.toContain(token);
    expect(s!.token_hash).toMatch(/^[0-9a-f]{64}$/);
    const [u] = await t.sql`SELECT password_hash FROM users WHERE id = ${user.id}`;
    expect(u!.password_hash).toMatch(/^\$argon2id\$/);
  });

  it('accepts an optional display name', async () => {
    const r = await t.req('POST', '/auth/signup', {
      json: { email: t.uniqueEmail(), password: 'longenough', displayName: 'Sam' },
    });
    expect(r.data.user.displayName).toBe('Sam');
  });

  it('rejects short passwords, bad emails and duplicates', async () => {
    expect((await t.req('POST', '/auth/signup', { json: { email: t.uniqueEmail(), password: 'short' } })).status).toBe(400);
    expect((await t.req('POST', '/auth/signup', { json: { email: 'nope', password: 'longenough' } })).status).toBe(400);
    const { email } = await t.signup();
    const dup = await t.req('POST', '/auth/signup', { json: { email: email.toUpperCase(), password: 'longenough' } });
    expect(dup.status).toBe(409);
  });
});

describe('login / logout', () => {
  it('logs in with the right password only', async () => {
    const { email, password } = await t.signup();
    expect((await t.req('POST', '/auth/login', { json: { email, password: 'wrong password' } })).status).toBe(401);
    expect((await t.req('POST', '/auth/login', { json: { email: 'nobody@example.com', password } })).status).toBe(401);
    const ok = await t.req('POST', '/auth/login', { json: { email: `  ${email.toUpperCase()} `, password } });
    expect(ok.status).toBe(200);
    expect(ok.data.token).toBeTruthy();
  });

  it('logout deletes only that session', async () => {
    const { email, password, token } = await t.signup();
    const second = (await t.req('POST', '/auth/login', { json: { email, password } })).data.token;
    expect((await t.req('POST', '/auth/logout', { token })).status).toBe(200);
    expect((await t.req('GET', '/me', { token })).status).toBe(401);
    expect((await t.req('GET', '/me', { token: second })).status).toBe(200);
  });

  it('rejects missing or bogus tokens', async () => {
    expect((await t.req('GET', '/me')).status).toBe(401);
    expect((await t.req('GET', '/me', { token: 'bogus' })).status).toBe(401);
  });

  it('keeps one session per phone (same push token)', async () => {
    const { email, password, token } = await t.signup();
    const pushToken = `ExponentPushToken[${Math.random().toString(36).slice(2)}]`;
    await t.req('PUT', '/me/push-token', { token, json: { token: pushToken } });
    const again = (await t.req('POST', '/auth/login', { json: { email, password } })).data.token;
    await t.req('PUT', '/me/push-token', { token: again, json: { token: pushToken } });
    expect((await t.req('GET', '/me', { token })).status).toBe(401);
    expect((await t.req('GET', '/me', { token: again })).status).toBe(200);
  });
});

describe('rate limiting', () => {
  it('limits repeated login attempts', async () => {
    const limited = await makeTestApp({ rateLimit: true });
    try {
      const { email } = await limited.signup();
      const statuses: number[] = [];
      for (let i = 0; i < 12; i++) {
        statuses.push((await limited.req('POST', '/auth/login', { json: { email, password: 'wrong password' } })).status);
      }
      expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
      expect(statuses.at(-1)).toBe(429);
    } finally {
      await limited.close();
    }
  });
});

describe('password reset', () => {
  it('answers the same way whether or not the email exists', async () => {
    const { email } = await t.signup();
    const real = await t.req('POST', '/auth/forgot', { json: { email } });
    const fake = await t.req('POST', '/auth/forgot', { json: { email: t.uniqueEmail() } });
    expect(real.status).toBe(200);
    expect(fake.status).toBe(200);
    expect(real.data).toEqual(fake.data);
  });

  it('emails a 6-digit code that resets the password and signs out other sessions', async () => {
    const { email, password, token } = await t.signup();
    await t.req('POST', '/auth/forgot', { json: { email } });
    await new Promise((r) => setTimeout(r, 20)); // mail is sent in the background
    const code = t.mailer.lastCodeFor(email);
    expect(code).toMatch(/^\d{6}$/);

    const [row] = await t.sql`
      SELECT pr.code_hash FROM password_resets pr JOIN users u ON u.id = pr.user_id WHERE u.email = ${email}`;
    expect(row!.code_hash).not.toContain(code!);

    const r = await t.req('POST', '/auth/reset', { json: { email, code, password: 'brand new password' } });
    expect(r.status).toBe(200);
    expect(r.data.token).toBeTruthy();

    expect((await t.req('GET', '/me', { token })).status).toBe(401);
    expect((await t.req('GET', '/me', { token: r.data.token })).status).toBe(200);
    expect((await t.req('POST', '/auth/login', { json: { email, password } })).status).toBe(401);
    expect((await t.req('POST', '/auth/login', { json: { email, password: 'brand new password' } })).status).toBe(200);

    // A code works only once.
    const reuse = await t.req('POST', '/auth/reset', { json: { email, code, password: 'another password' } });
    expect(reuse.status).toBe(400);
  });

  it('allows at most 5 tries per code', async () => {
    const { email } = await t.signup();
    await t.req('POST', '/auth/forgot', { json: { email } });
    await new Promise((r) => setTimeout(r, 20));
    const code = t.mailer.lastCodeFor(email)!;
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      expect((await t.req('POST', '/auth/reset', { json: { email, code: wrong, password: 'whatever123' } })).status).toBe(400);
    }
    const right = await t.req('POST', '/auth/reset', { json: { email, code, password: 'whatever123' } });
    expect(right.status).toBe(400);
  });

  it('rejects expired codes', async () => {
    const { email } = await t.signup();
    await t.req('POST', '/auth/forgot', { json: { email } });
    await new Promise((r) => setTimeout(r, 20));
    const code = t.mailer.lastCodeFor(email)!;
    await t.sql`
      UPDATE password_resets SET expires_at = now() - interval '1 minute'
      WHERE user_id = (SELECT id FROM users WHERE email = ${email})`;
    const r = await t.req('POST', '/auth/reset', { json: { email, code, password: 'whatever123' } });
    expect(r.status).toBe(400);
  });

  it('only the newest code is valid', async () => {
    const { email } = await t.signup();
    await t.req('POST', '/auth/forgot', { json: { email } });
    await new Promise((r) => setTimeout(r, 20));
    const first = t.mailer.lastCodeFor(email)!;
    await t.req('POST', '/auth/forgot', { json: { email } });
    await new Promise((r) => setTimeout(r, 20));
    const second = t.mailer.lastCodeFor(email)!;
    if (first !== second) {
      expect((await t.req('POST', '/auth/reset', { json: { email, code: first, password: 'whatever123' } })).status).toBe(400);
    }
    expect((await t.req('POST', '/auth/reset', { json: { email, code: second, password: 'whatever123' } })).status).toBe(200);
  });
});
