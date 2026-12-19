import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { makeTestApp, testPng, type TestCtx } from './helpers';

let t: TestCtx;
beforeAll(async () => {
  t = await makeTestApp();
});
afterAll(() => t.close());

describe('drawings', () => {
  it('uploads a PNG, stores it plus a thumbnail, and pushes a data-only message to the partner', async () => {
    const { a, b } = await t.couple();
    await t.req('PUT', '/me/push-token', { token: b.token, json: { token: 'ExponentPushToken[partner-b]' } });
    t.pusher.sent = [];

    const png = await testPng(1080, 1920);
    const r = await t.upload(a.token, png, { hasPhoto: 'true' });
    expect(r.status).toBe(201);
    expect(r.data).toMatchObject({ fromMe: true, width: 1080, height: 1920, hasPhoto: true, senderUserId: a.user.id });

    const [row] = await t.sql`SELECT storage_key, thumb_key FROM drawings WHERE id = ${r.data.id}`;
    expect(row!.storage_key).toMatch(/\.png$/);

    const push = t.pusher.sent.find((p) => p.to === 'ExponentPushToken[partner-b]');
    expect(push).toBeTruthy();
    expect(push!.data).toEqual({ type: 'drawing', drawingId: r.data.id });
    expect(push!.title).toBeUndefined();
    expect(push!.body).toBeUndefined();
    expect(push!.priority).toBe('high');

    // Partner can read the full image and the thumbnail.
    const img = await t.req('GET', `/drawings/${r.data.id}/image`, { token: b.token });
    expect(img.status).toBe(200);
    expect(img.headers.get('content-type')).toBe('image/png');
    expect(Buffer.compare(img.data, png)).toBe(0);

    const thumb = await t.req('GET', `/drawings/${r.data.id}/thumb`, { token: b.token });
    expect(thumb.status).toBe(200);
    const meta = await sharp(thumb.data).metadata();
    expect(meta.width).toBe(480);

    // Latest for b = a's drawing; latest for a = nothing (a hasn't received anything).
    expect((await t.req('GET', '/drawings/latest', { token: b.token })).data.drawing.id).toBe(r.data.id);
    expect((await t.req('GET', '/drawings/latest', { token: a.token })).data.drawing).toBeNull();
  });

  it("another couple can't read, list or delete them", async () => {
    const { a } = await t.couple();
    const other = await t.couple();
    const loner = await t.signup();
    const id = (await t.upload(a.token)).data.id;

    for (const tok of [other.a.token, other.b.token, loner.token]) {
      expect((await t.req('GET', `/drawings/${id}/image`, { token: tok })).status).toBe(404);
      expect((await t.req('GET', `/drawings/${id}/thumb`, { token: tok })).status).toBe(404);
      expect((await t.req('GET', `/drawings/${id}`, { token: tok })).status).toBe(404);
      expect((await t.req('DELETE', `/drawings/${id}`, { token: tok })).status).toBe(404);
    }
    const list = await t.req('GET', '/drawings', { token: other.a.token });
    expect(list.data.items.find((d: { id: string }) => d.id === id)).toBeUndefined();
    expect((await t.req('GET', '/drawings', { token: loner.token })).status).toBe(403);
    expect((await t.req('GET', `/drawings/${id}/image`)).status).toBe(401);
    // Still there for the owners.
    expect((await t.req('GET', `/drawings/${id}/image`, { token: a.token })).status).toBe(200);
  });

  it('lists history newest first with pagination and sender info', async () => {
    const { a, b } = await t.couple();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await t.upload(i % 2 ? b.token : a.token)).data.id);

    const p1 = await t.req('GET', '/drawings?limit=2', { token: a.token });
    expect(p1.data.items.map((d: { id: string }) => d.id)).toEqual([ids[4], ids[3]]);
    expect(p1.data.items[1].fromMe).toBe(false);
    expect(p1.data.nextCursor).toBe(ids[3]);
    const p2 = await t.req('GET', `/drawings?limit=2&before=${p1.data.nextCursor}`, { token: a.token });
    expect(p2.data.items.map((d: { id: string }) => d.id)).toEqual([ids[2], ids[1]]);
    const p3 = await t.req('GET', `/drawings?limit=2&before=${p2.data.nextCursor}`, { token: a.token });
    expect(p3.data.items.map((d: { id: string }) => d.id)).toEqual([ids[0]]);
    expect(p3.data.nextCursor).toBeNull();
  });

  it('deletes a drawing and its files', async () => {
    const { a, b } = await t.couple();
    const id = (await t.upload(a.token)).data.id;
    const [row] = await t.sql`SELECT storage_key FROM drawings WHERE id = ${id}`;
    expect((await t.req('DELETE', `/drawings/${id}`, { token: b.token })).status).toBe(200);
    expect((await t.req('GET', `/drawings/${id}/image`, { token: a.token })).status).toBe(404);
    expect(await t.storage.get(row!.storage_key)).toBeNull();
    const list = await t.req('GET', '/drawings', { token: a.token });
    expect(list.data.items).toHaveLength(0);
  });

  it('rejects non-PNGs, oversized uploads and unpaired senders', async () => {
    const { a } = await t.couple();
    const jpeg = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } }).jpeg().toBuffer();
    expect((await t.upload(a.token, jpeg)).status).toBe(415);
    expect((await t.upload(a.token, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100)]))).status).toBe(415);
    const big = Buffer.alloc(6 * 1024 * 1024, 1);
    expect((await t.upload(a.token, big)).status).toBe(413);
    const loner = await t.signup();
    expect((await t.upload(loner.token)).status).toBe(403);
  });
});

describe('send again', () => {
  it('puts an old drawing back on the partner lock screen without a new history entry', async () => {
    const { a, b } = await t.couple();
    await t.req('PUT', '/me/push-token', { token: b.token, json: { token: 'ExponentPushToken[resend-b]' } });
    const first = (await t.upload(a.token)).data.id as string;
    const second = (await t.upload(a.token)).data.id as string;
    expect((await t.req('GET', '/drawings/latest', { token: b.token })).data.drawing.id).toBe(second);

    t.pusher.sent = [];
    expect((await t.req('POST', `/drawings/${first}/resend`, { token: a.token })).status).toBe(200);
    expect(t.pusher.sent.find((m) => m.to === 'ExponentPushToken[resend-b]')?.data).toEqual({ type: 'drawing', drawingId: first });
    expect((await t.req('GET', '/drawings/latest', { token: b.token })).data.drawing.id).toBe(first);
    const list = (await t.req('GET', '/drawings', { token: b.token })).data.items.map((d: { id: string }) => d.id);
    expect(list).toEqual([second, first]);

    // B can send A's drawing back to A.
    expect((await t.req('POST', `/drawings/${second}/resend`, { token: b.token })).status).toBe(200);
    expect((await t.req('GET', '/drawings/latest', { token: a.token })).data.drawing.id).toBe(second);
    // Another couple can't.
    const other = await t.couple();
    expect((await t.req('POST', `/drawings/${first}/resend`, { token: other.a.token })).status).toBe(404);
  });
});

describe('loving a drawing', () => {
  it('shows the heart to both and notifies the sender once', async () => {
    const { a, b } = await t.couple();
    await t.req('PUT', '/me/push-token', { token: a.token, json: { token: 'ExponentPushToken[love-a]', tapChannel: 'tap_heartbeat_v4' } });
    const id = (await t.upload(a.token)).data.id as string;
    const love = (token: string, loved: unknown) => t.req('PUT', `/drawings/${id}/love`, { token, json: { loved } });
    expect((await t.req('GET', `/drawings/${id}`, { token: b.token })).data.loved).toBe(false);

    t.pusher.sent = [];
    const r = await love(b.token, true);
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ id, loved: true, fromMe: false });
    expect(t.pusher.sent).toEqual([
      {
        to: 'ExponentPushToken[love-a]',
        data: { type: 'love', drawingId: id },
        title: `${b.username} loved your drawing ♡`,
        channelId: 'tap_heartbeat_v4',
        priority: 'high',
        ttl: 86400,
      },
    ]);
    expect((await t.req('GET', '/drawings', { token: a.token })).data.items[0].loved).toBe(true);

    // Off and on again: the heart follows, without another notification.
    await love(b.token, false);
    expect((await t.req('GET', `/drawings/${id}`, { token: a.token })).data.loved).toBe(false);
    await love(b.token, true);
    expect((await t.req('GET', `/drawings/${id}`, { token: a.token })).data.loved).toBe(true);
    expect(t.pusher.sent).toHaveLength(1);
  });

  it('is only for drawings your partner sent you', async () => {
    const { a } = await t.couple();
    const other = await t.couple();
    const id = (await t.upload(a.token)).data.id as string;
    expect((await t.req('PUT', `/drawings/${id}/love`, { token: a.token, json: { loved: true } })).status).toBe(403);
    expect((await t.req('PUT', `/drawings/${id}/love`, { token: other.a.token, json: { loved: true } })).status).toBe(404);
    expect((await t.req('PUT', `/drawings/${id}/love`, { token: a.token, json: { loved: 'yes' } })).status).toBe(400);
  });
});

describe('taps', () => {
  it('sends a visible heartbeat push and shows up as the latest tap for the partner only', async () => {
    const { a, b } = await t.couple();
    await t.req('PUT', '/me/push-token', { token: b.token, json: { token: 'ExponentPushToken[tap-b]' } });
    t.pusher.sent = [];
    expect((await t.req('GET', '/taps/latest', { token: b.token })).data).toEqual({ tap: null });

    const sent = await t.req('POST', '/taps', { token: a.token, json: { pattern: 'heartbeat' } });
    expect(sent.status).toBe(201);
    const p = t.pusher.sent.find((m) => m.to === 'ExponentPushToken[tap-b]')!;
    // An older build that didn't report its channel gets the original one.
    expect(p.channelId).toBe('tap_heartbeat_v2');
    expect(p.title).toBe(`${a.username} is thinking of you ♡`);
    expect(p.body).toBeUndefined();
    expect(p.data).toEqual({ type: 'tap', pattern: 'heartbeat', tapId: sent.data.id });
    expect((await t.req('POST', '/taps', { token: a.token, json: { pattern: 'nope' } })).status).toBe(400);

    const latest = await t.req('GET', '/taps/latest', { token: b.token });
    expect(latest.data.tap.id).toBe(sent.data.id);
    // The sender doesn't see their own tap as incoming.
    expect((await t.req('GET', '/taps/latest', { token: a.token })).data).toEqual({ tap: null });
  });

  it("uses the heartbeat channel the partner's phone reported", async () => {
    const { a, b } = await t.couple();
    await t.req('PUT', '/me/push-token', { token: b.token, json: { token: 'ExponentPushToken[ch-b]', tapChannel: 'tap_heartbeat_v3' } });
    t.pusher.sent = [];
    await t.req('POST', '/taps', { token: a.token, json: { pattern: 'heartbeat' } });
    expect(t.pusher.sent.find((m) => m.to === 'ExponentPushToken[ch-b]')!.channelId).toBe('tap_heartbeat_v3');
    const bad = await t.req('PUT', '/me/push-token', { token: b.token, json: { token: 'x', tapChannel: 'Bad Channel!' } });
    expect(bad.status).toBe(400);
  });
});

describe('health', () => {
  it('reports ok', async () => {
    const r = await t.req('GET', '/health');
    expect(r.status).toBe(200);
    expect(r.data.ok).toBe(true);
  });
});
