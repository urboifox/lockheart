import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { makeTestApp, type TestCtx } from './helpers';

let t: TestCtx;
beforeAll(async () => {
  t = await makeTestApp();
});
afterAll(() => t.close());

const address = () => `${t.uniqueUsername()}@example.com`;
const mailsTo = (to: string) => t.mailer.sent.filter((m) => m.to === to);
const lastCode = (to: string) => /\b\d{6}\b/.exec(mailsTo(to).at(-1)!.subject)![0];
const wrong = (code: string) => (code === '000000' ? '000001' : '000000');
const login = (username: string, password: string) => t.req('POST', '/auth/login', { json: { username, password } });

/** Someone with a confirmed email. */
async function withEmail() {
  const u = await t.signup();
  const email = address();
  await t.req('PUT', '/me/email', { token: u.token, json: { email } });
  const r = await t.req('POST', '/me/email/verify', { token: u.token, json: { code: lastCode(email) } });
  expect(r.data).toMatchObject({ email, emailPending: null });
  return { ...u, email };
}
async function forgot(username: string, email: string) {
  const before = mailsTo(email).length;
  expect((await t.req('POST', '/auth/forgot', { json: { username } })).data).toEqual({ ok: true });
  await vi.waitFor(() => expect(mailsTo(email).length).toBe(before + 1));
  return lastCode(email);
}

describe('email', () => {
  it('is optional at sign-up and only counts once confirmed', async () => {
    const plain = await t.req('POST', '/auth/signup', { json: { username: t.uniqueUsername(), password: 'long enough pw' } });
    expect(plain.data.user).toMatchObject({ email: null, emailPending: null });

    const email = address();
    const r = await t.req('POST', '/auth/signup', {
      json: { username: t.uniqueUsername(), password: 'long enough pw', email: ` ${email.toUpperCase()} ` },
    });
    expect(r.status).toBe(201);
    expect(r.data.user).toMatchObject({ email: null, emailPending: email });
    expect((await login(email, 'long enough pw')).status).toBe(401);
    const code = lastCode(email);
    expect((await t.req('POST', '/me/email/verify', { token: r.data.token, json: { code: wrong(code) } })).data.error).toBe('wrong_code');
    expect((await t.req('POST', '/me/email/verify', { token: r.data.token, json: { code } })).data.email).toBe(email);
    expect((await t.req('GET', '/me', { token: r.data.token })).data).toMatchObject({ email, emailPending: null });
    expect((await login(email.toUpperCase(), 'long enough pw')).status).toBe(200);
    expect((await login(r.data.user.username, 'long enough pw')).status).toBe(200);
    const bad = await t.req('POST', '/auth/signup', { json: { username: t.uniqueUsername(), password: 'long enough pw', email: 'nope' } });
    expect(bad.status).toBe(400);
  });

  it('belongs to one account, whoever confirms it first', async () => {
    const taken = await withEmail();
    const other = await t.signup();
    expect((await t.req('PUT', '/me/email', { token: other.token, json: { email: taken.email } })).data.error).toBe('email_taken');
    const up = await t.req('POST', '/auth/signup', {
      json: { username: t.uniqueUsername(), password: 'long enough pw', email: taken.email },
    });
    expect(up.data.error).toBe('email_taken');

    const third = await t.signup();
    const email = address();
    await t.req('PUT', '/me/email', { token: other.token, json: { email } });
    const first = lastCode(email);
    await t.req('PUT', '/me/email', { token: third.token, json: { email } });
    const second = lastCode(email);
    // A code only works for the account it was sent for.
    if (first !== second)
      expect((await t.req('POST', '/me/email/verify', { token: other.token, json: { code: second } })).status).toBe(400);
    expect((await t.req('POST', '/me/email/verify', { token: third.token, json: { code: second } })).status).toBe(200);
    expect((await t.req('POST', '/me/email/verify', { token: other.token, json: { code: first } })).data.error).toBe('email_taken');
  });

  it('can be changed and removed, and the old address hears about it', async () => {
    const u = await withEmail();
    const next = address();
    expect((await t.req('PUT', '/me/email', { token: u.token, json: { email: next } })).data).toMatchObject({
      email: u.email,
      emailPending: next,
    });
    // Changed your mind: the confirmed one stays.
    expect((await t.req('DELETE', '/me/email', { token: u.token })).data).toMatchObject({ email: u.email, emailPending: null });
    await t.req('PUT', '/me/email', { token: u.token, json: { email: next } });
    const reset = await forgot(u.username, u.email);
    await t.req('POST', '/me/email/verify', { token: u.token, json: { code: lastCode(next) } });
    await vi.waitFor(() => expect(mailsTo(u.email).at(-1)!.subject).toContain('changed'));
    const old = await t.req('POST', '/auth/reset', { json: { username: u.username, code: reset, password: 'taken over 123' } });
    expect(old.data.error).toBe('wrong_code');
    expect((await t.req('DELETE', '/me/email', { token: u.token })).data).toMatchObject({ email: null, emailPending: null });
    expect((await login(next, u.password)).status).toBe(401);
  });

  it('says so when the email could not be sent', async () => {
    const u = await t.signup();
    const send = vi.spyOn(t.mailer, 'send').mockRejectedValueOnce(new Error('down'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await t.req('PUT', '/me/email', { token: u.token, json: { email: address() } });
    expect([r.status, r.data.error]).toEqual([503, 'email_failed']);
    send.mockRestore();
    log.mockRestore();
  });
});

describe('forgot password', () => {
  it('sets a new password with the code, and signs out everywhere else', async () => {
    const u = await withEmail();
    for (const who of [u.username, u.email]) {
      const code = await forgot(who, u.email);
      const r = await t.req('POST', '/auth/reset', { json: { username: who, code, password: `new password ${who}` } });
      expect(r.status).toBe(200);
      expect((await t.req('GET', '/me', { token: r.data.token })).status).toBe(200);
      expect((await t.req('GET', '/me', { token: u.token })).status).toBe(401);
      expect((await login(u.username, `new password ${who}`)).status).toBe(200);
      // Once only.
      expect((await t.req('POST', '/auth/reset', { json: { username: who, code, password: 'again again' } })).data.error).toBe(
        'wrong_code',
      );
    }
    expect((await login(u.username, u.password)).status).toBe(401);
  });

  it('gives up on a code after five wrong tries, or when it is too old', async () => {
    const u = await withEmail();
    const reset = (code: string) => t.req('POST', '/auth/reset', { json: { username: u.username, code, password: 'another password' } });
    let code = await forgot(u.username, u.email);
    for (let i = 0; i < 5; i++) expect((await reset(wrong(code))).data.error).toBe('wrong_code');
    expect((await reset(code)).data.error).toBe('wrong_code');
    code = await forgot(u.username, u.email);
    await t.sql`UPDATE email_codes SET expires_at = now() - interval '1 second' WHERE user_id = ${u.user.id}`;
    expect((await reset(code)).data.error).toBe('wrong_code');
    code = await forgot(u.username, u.email);
    expect((await reset(code)).status).toBe(200);
  });

  it('answers the same without an account or a confirmed email, and sends nothing', async () => {
    const u = await t.signup();
    const pending = address();
    await t.req('PUT', '/me/email', { token: u.token, json: { email: pending } });
    const before = t.mailer.sent.length;
    for (const username of [u.username, pending, 'nobody_here', 'nobody@example.com'])
      expect((await t.req('POST', '/auth/forgot', { json: { username } })).data).toEqual({ ok: true });
    // A code for confirming the email can't reset the password.
    const r = await t.req('POST', '/auth/reset', { json: { username: u.username, code: lastCode(pending), password: 'another password' } });
    expect(r.data.error).toBe('wrong_code');
    expect(t.mailer.sent.length).toBe(before);
  });
});
