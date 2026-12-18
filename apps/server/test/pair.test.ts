import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeTestApp, type TestCtx } from './helpers';

let t: TestCtx;
beforeAll(async () => {
  t = await makeTestApp();
});
afterAll(() => t.close());

describe('pairing', () => {
  it('pairs two people with a 6-character code', async () => {
    const a = await t.signup();
    const b = await t.signup();
    const created = await t.req('POST', '/pair/create', { token: a.token });
    expect(created.status).toBe(201);
    expect(created.data.code).toMatch(/^[A-Z2-9]{6}$/);

    // Creating again while waiting returns the same code.
    expect((await t.req('POST', '/pair/create', { token: a.token })).data.code).toBe(created.data.code);

    const waiting = await t.req('GET', '/couple', { token: a.token });
    expect(waiting.data.partner).toBeNull();
    expect(waiting.data.pairCode).toBe(created.data.code);

    const joined = await t.req('POST', '/pair/join', { token: b.token, json: { code: created.data.code.toLowerCase() } });
    expect(joined.status).toBe(200);
    expect(joined.data.paired).toBe(true);

    const ca = await t.req('GET', '/couple', { token: a.token });
    const cb = await t.req('GET', '/couple', { token: b.token });
    expect(ca.data.id).toBe(cb.data.id);
    expect(ca.data.partner.id).toBe(b.user.id);
    expect(cb.data.partner.id).toBe(a.user.id);
    expect(ca.data.pairCode).toBeNull();
    expect((await t.req('GET', '/me', { token: a.token })).data.paired).toBe(true);
  });

  it('a couple has exactly two people', async () => {
    const { a } = await t.couple();
    const c = await t.signup();
    // a is paired, so cannot create a new code.
    expect((await t.req('POST', '/pair/create', { token: a.token })).status).toBe(409);
    // The used code is gone.
    const x = await t.signup();
    const code = (await t.req('POST', '/pair/create', { token: x.token })).data.code;
    expect((await t.req('POST', '/pair/join', { token: c.token, json: { code } })).status).toBe(200);
    const d = await t.signup();
    expect((await t.req('POST', '/pair/join', { token: d.token, json: { code } })).status).toBe(404);
  });

  it('rejects unknown codes and your own code', async () => {
    const a = await t.signup();
    expect((await t.req('POST', '/pair/join', { token: a.token, json: { code: 'ZZZZZZ' } })).status).toBe(404);
    expect((await t.req('POST', '/pair/join', { token: a.token, json: { code: 'bad!' } })).status).toBe(400);
    const code = (await t.req('POST', '/pair/create', { token: a.token })).data.code;
    expect((await t.req('POST', '/pair/join', { token: a.token, json: { code } })).status).toBe(409);
  });

  it('leaving unpairs; the partner can share a new code', async () => {
    const { a, b } = await t.couple();
    expect((await t.req('POST', '/pair/leave', { token: b.token })).data.paired).toBe(false);
    expect((await t.req('GET', '/couple', { token: b.token })).status).toBe(404);
    const ca = await t.req('GET', '/couple', { token: a.token });
    expect(ca.data.partner).toBeNull();
    const code = (await t.req('POST', '/pair/create', { token: a.token })).data.code;
    expect((await t.req('POST', '/pair/join', { token: b.token, json: { code } })).status).toBe(200);
  });

  it('stores the together-since date', async () => {
    const { a, b } = await t.couple();
    expect((await t.req('GET', '/couple', { token: a.token })).data.togetherSince).toBeNull();
    expect((await t.req('PUT', '/couple/together', { token: a.token, json: { date: '2021-03-14' } })).status).toBe(200);
    expect((await t.req('GET', '/couple', { token: b.token })).data.togetherSince).toBe('2021-03-14');
    expect((await t.req('PUT', '/couple/together', { token: a.token, json: { date: 'soon' } })).status).toBe(400);
  });

  it('computes distance (km, 1 decimal) and the countdown', async () => {
    const { a, b } = await t.couple();
    await t.req('PUT', '/me/location', { token: a.token, json: { lat: 52.52, lng: 13.405 } }); // Berlin
    await t.req('PUT', '/me/location', { token: b.token, json: { lat: 48.8566, lng: 2.3522 } }); // Paris
    const future = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    expect(
      (await t.req('PUT', '/couple/countdown', { token: b.token, json: { date: future, label: 'Wedding' } })).status,
    ).toBe(200);
    const r = await t.req('GET', '/couple', { token: a.token });
    expect(r.data.distanceKm).toBeGreaterThan(870);
    expect(r.data.distanceKm).toBeLessThan(885);
    expect(Math.round(r.data.distanceKm * 10)).toBe(r.data.distanceKm * 10);
    expect(r.data.countdown).toEqual({ date: future, label: 'Wedding', daysLeft: 10 });
    expect((await t.req('PUT', '/me/location', { token: a.token, json: { lat: 200, lng: 0 } })).status).toBe(400);
  });

  it("refreshes the partner's distance widget only when someone really moves", async () => {
    const { a, b } = await t.couple();
    await t.req('PUT', '/me/push-token', { token: b.token, json: { token: 'ExponentPushToken[loc-b]' } });
    const toB = () => t.pusher.sent.filter((m) => m.to === 'ExponentPushToken[loc-b]' && m.data.type === 'couple_updated');
    t.pusher.sent = [];
    await t.req('PUT', '/me/location', { token: a.token, json: { lat: 52.52, lng: 13.405 } }); // first fix
    expect(toB()).toHaveLength(1);
    await t.req('PUT', '/me/location', { token: a.token, json: { lat: 52.5201, lng: 13.4051 } }); // ~15 m: no push
    expect(toB()).toHaveLength(1);
    await t.req('PUT', '/me/location', { token: a.token, json: { lat: 52.53, lng: 13.405 } }); // ~1.1 km
    expect(toB()).toHaveLength(2);
  });
});
