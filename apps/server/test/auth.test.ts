import { pageRoutes } from '../src/pages';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeTestApp, type TestCtx } from './helpers';

let t: TestCtx;
beforeAll(async () => {
  t = await makeTestApp();
});
afterAll(() => t.close());

describe('signup', () => {
  it('creates an account and returns a session token', async () => {
    const username = t.uniqueUsername();
    const r = await t.req('POST', '/auth/signup', { json: { username: username.toUpperCase(), password: 'longenough' } });
    expect(r.status).toBe(201);
    expect(r.data.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(r.data.user).toMatchObject({ username, displayName: null, coupleId: null, paired: false });

    const me = await t.req('GET', '/me', { token: r.data.token });
    expect(me.status).toBe(200);
    expect(me.data.username).toBe(username);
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
      json: { username: t.uniqueUsername(), password: 'longenough', displayName: 'Sam' },
    });
    expect(r.data.user.displayName).toBe('Sam');
  });

  it('rejects short passwords, bad usernames and duplicates', async () => {
    expect((await t.req('POST', '/auth/signup', { json: { username: t.uniqueUsername(), password: 'short' } })).status).toBe(400);
    expect((await t.req('POST', '/auth/signup', { json: { username: 'no spaces!', password: 'longenough' } })).status).toBe(400);
    const { username } = await t.signup();
    const dup = await t.req('POST', '/auth/signup', { json: { username: username.toUpperCase(), password: 'longenough' } });
    expect(dup.status).toBe(409);
  });
});

describe('login / logout', () => {
  it('logs in with the right password only', async () => {
    const { username, password } = await t.signup();
    expect((await t.req('POST', '/auth/login', { json: { username, password: 'wrong password' } })).status).toBe(401);
    expect((await t.req('POST', '/auth/login', { json: { username: 'nobody_here', password } })).status).toBe(401);
    const ok = await t.req('POST', '/auth/login', { json: { username: `  ${username.toUpperCase()} `, password } });
    expect(ok.status).toBe(200);
    expect(ok.data.token).toBeTruthy();
  });

  it('one phone per person: signing in signs the other one out, and logging out ends it', async () => {
    const { username, password, token } = await t.signup();
    const someoneElse = await t.signup();
    const second = (await t.req('POST', '/auth/login', { json: { username, password } })).data.token;
    expect((await t.req('GET', '/me', { token })).status).toBe(401);
    expect((await t.req('GET', '/me', { token: second })).status).toBe(200);
    // A wrong password signs nobody out.
    await t.req('POST', '/auth/login', { json: { username, password: 'wrong password' } });
    expect((await t.req('GET', '/me', { token: second })).status).toBe(200);
    expect((await t.req('POST', '/auth/logout', { token: second })).status).toBe(200);
    expect((await t.req('GET', '/me', { token: second })).status).toBe(401);
    expect((await t.req('GET', '/me', { token: someoneElse.token })).status).toBe(200);
  });

  it('rejects missing or bogus tokens', async () => {
    expect((await t.req('GET', '/me')).status).toBe(401);
    expect((await t.req('GET', '/me', { token: 'bogus' })).status).toBe(401);
  });

  it('keeps one session per phone (same push token)', async () => {
    const { username, password, token } = await t.signup();
    const pushToken = `ExponentPushToken[${Math.random().toString(36).slice(2)}]`;
    await t.req('PUT', '/me/push-token', { token, json: { token: pushToken } });
    const again = (await t.req('POST', '/auth/login', { json: { username, password } })).data.token;
    await t.req('PUT', '/me/push-token', { token: again, json: { token: pushToken } });
    expect((await t.req('GET', '/me', { token })).status).toBe(401);
    expect((await t.req('GET', '/me', { token: again })).status).toBe(200);
  });
});

describe('rate limiting', () => {
  it('limits repeated login attempts', async () => {
    const limited = await makeTestApp({ rateLimit: true });
    try {
      const { username } = await limited.signup();
      const statuses: number[] = [];
      for (let i = 0; i < 12; i++) {
        statuses.push((await limited.req('POST', '/auth/login', { json: { username, password: 'wrong password' } })).status);
      }
      expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
      expect(statuses.at(-1)).toBe(429);
    } finally {
      await limited.close();
    }
  });
});

describe('account deletion', () => {
  it('needs the password, then removes the account and what it sent; the partner keeps theirs', async () => {
    const { a, b } = await t.couple();
    const mine = (await t.upload(a.token)).data.id as string;
    const theirs = (await t.upload(b.token)).data.id as string;
    await t.req('POST', '/taps', { token: a.token, json: { pattern: 'heartbeat' } });

    expect((await t.req('DELETE', '/me', { token: a.token, json: { password: 'wrong password' } })).status).toBe(401);
    expect((await t.req('DELETE', '/me', { token: a.token, json: { password: a.password } })).status).toBe(200);

    expect((await t.req('GET', '/me', { token: a.token })).status).toBe(401);
    expect((await t.req('POST', '/auth/login', { json: { username: a.username, password: a.password } })).status).toBe(401);
    const left = (await t.req('GET', '/drawings', { token: b.token })).data.items.map((d: { id: string }) => d.id);
    expect(left).toEqual([theirs]);
    expect(left).not.toContain(mine);
    expect((await t.req('GET', '/me', { token: b.token })).data.paired).toBe(false);
  });
});

describe('public pages', () => {
  it('serves the privacy policy and account deletion page without sign-in', async () => {
    expect((await t.req('GET', '/privacy')).status).toBe(200);
    expect((await t.req('GET', '/delete-account')).status).toBe(200);
  });

  it('shows the front page and its pictures, with the store link once there is one', async () => {
    const front = await t.req('GET', '/');
    expect(front.status).toBe(200);
    expect(String(front.data)).toContain('Coming soon to Google Play');
    expect((await t.req('GET', '/site/together.webp')).headers.get('content-type')).toBe('image/webp');
    const lenis = await t.req('GET', '/site/lenis.js');
    expect(lenis.headers.get('content-type')).toContain('javascript');
    expect(String(lenis.data)).toContain('globalThis.Lenis=');
    expect(String(front.data)).not.toContain('{{');
    // Only what the page asks for, not the page's own source.
    expect((await t.req('GET', '/site/page.js')).status).toBe(404);
    expect((await t.req('GET', '/site/index.html')).status).toBe(404);
    const live = await (await pageRoutes('https://play.google.com/store/apps/details?id=a&hl=en').request('/')).text();
    expect(live).toContain('href="https://play.google.com/store/apps/details?id=a&amp;hl=en"');
    expect(live).not.toContain('Coming soon');
  });
});
