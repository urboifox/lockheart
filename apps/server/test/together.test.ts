import { STATUSES } from '@lockheart/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { BOARD_CARD } from '@lockheart/shared';
import { freeSpot } from '../src/board';
import { makeTestApp, type TestCtx } from './helpers';

let t: TestCtx;
beforeAll(async () => {
  t = await makeTestApp();
});
afterAll(() => t.close());

const jpeg = (width = 2400, height = 1200) =>
  sharp({ create: { width, height, channels: 3, background: '#88aaff' } })
    .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '30/1 2/1 0/1' } })
    .jpeg()
    .toBuffer();

function form(fields: Record<string, string>, image?: Buffer) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  if (image) f.append('image', new Blob([new Uint8Array(image)], { type: 'image/jpeg' }), 'photo.jpg');
  return f;
}

async function withPush() {
  const pair = await t.couple();
  const to = `ExponentPushToken[${randomUUID()}]`;
  await t.req('PUT', '/me/push-token', { token: pair.b.token, json: { token: to } });
  t.pusher.sent = [];
  return { ...pair, sentToB: () => t.pusher.sent.filter((p) => p.to === to) };
}

describe('status', () => {
  it('notifies the partner when it changes, can be cleared, and expires after a day', async () => {
    const { a, b, sentToB } = await withPush();
    const r = await t.req('PUT', '/me/status', { token: a.token, json: { status: 'hungry' } });
    expect(r.data.status.id).toBe('hungry');
    // A silent refresh for the widgets, and the notification.
    const visible = () => sentToB().filter((p) => p.title);
    expect(sentToB()).toHaveLength(2);
    expect(visible()).toEqual([expect.objectContaining({ data: { type: 'couple_updated' }, title: expect.stringMatching(/ is hungry$/) })]);
    // Picking the same one again says nothing new.
    await t.req('PUT', '/me/status', { token: a.token, json: { status: 'hungry' } });
    expect(visible()).toHaveLength(1);

    expect((await t.req('GET', '/couple', { token: b.token })).data.partner.status.id).toBe('hungry');
    expect((await t.req('GET', '/couple', { token: a.token })).data.myStatus.id).toBe('hungry');
    expect((await t.req('GET', '/live', { token: b.token })).data.partnerStatus.id).toBe('hungry');

    await t.sql`UPDATE users SET status_at = now() - interval '25 hours' WHERE id = ${a.user.id}`;
    expect((await t.req('GET', '/live', { token: b.token })).data.partnerStatus).toBeNull();

    await t.req('PUT', '/me/status', { token: a.token, json: { status: 'sleeping' } });
    await t.req('PUT', '/me/status', { token: a.token, json: { status: null } });
    expect(visible().map((p) => p.title!.split(' is ')[1])).toEqual(['hungry', 'going to sleep']);
    expect((await t.req('GET', '/couple', { token: b.token })).data.partner.status).toBeNull();
    expect((await t.req('PUT', '/me/status', { token: a.token, json: { status: 'nope' } })).status).toBe(400);
  });

  it('knows every status in the list', async () => {
    const { a, b } = await t.couple();
    for (const { id } of STATUSES) {
      expect((await t.req('PUT', '/me/status', { token: a.token, json: { status: id } })).status).toBe(200);
      expect((await t.req('GET', '/live', { token: b.token })).data.partnerStatus.id).toBe(id);
    }
  });
});

describe('todos', () => {
  it('both can add, finish, reopen, rename and delete; nobody else can', async () => {
    const { a, b } = await t.couple();
    const other = await t.couple();
    const { data: hike, status } = await t.req('POST', '/todos', { token: a.token, json: { title: '  Go hiking ' } });
    expect(status).toBe(201);
    expect(hike).toMatchObject({ title: 'Go hiking', doneAt: null });
    await t.req('POST', '/todos', { token: b.token, json: { title: 'Cook together' } });

    const done = await t.req('PUT', `/todos/${hike.id}`, { token: b.token, json: { done: true } });
    expect(done.data.doneAt).toBeTruthy();
    const again = await t.req('PUT', `/todos/${hike.id}`, { token: a.token, json: { done: true, title: 'Hike' } });
    expect(again.data).toMatchObject({ doneAt: done.data.doneAt, title: 'Hike' });
    // Unfinished ones come first.
    const list = (await t.req('GET', '/todos', { token: a.token })).data.items;
    expect(list.map((x: any) => x.title)).toEqual(['Cook together', 'Hike']);
    expect((await t.req('PUT', `/todos/${hike.id}`, { token: a.token, json: { done: false } })).data.doneAt).toBeNull();

    expect((await t.req('PUT', `/todos/${hike.id}`, { token: other.a.token, json: { done: true } })).status).toBe(404);
    expect((await t.req('DELETE', `/todos/${hike.id}`, { token: other.a.token })).status).toBe(404);
    expect((await t.req('POST', '/todos', { token: a.token, json: { title: '   ' } })).status).toBe(400);
    expect((await t.req('DELETE', `/todos/${hike.id}`, { token: b.token })).status).toBe(200);
    expect((await t.req('GET', '/todos', { token: a.token })).data.items).toHaveLength(1);
  });
});

describe('board', () => {
  it('never puts two cards on top of each other', () => {
    const cards: { x: number; y: number }[] = [];
    for (let i = 0; i < 80; i++) cards.push(freeSpot(cards));
    expect(cards[0]).toEqual({ x: 0, y: 0 });
    cards.forEach((p, i) =>
      cards.slice(i + 1).forEach((q) => {
        expect(Math.abs(p.x - q.x) >= BOARD_CARD.width || Math.abs(p.y - q.y) >= BOARD_CARD.height).toBe(true);
      }),
    );
  });

  it('adds a photo without its GPS data, tells the partner, and can be moved, edited and deleted', async () => {
    const { a, b, sentToB } = await withPush();
    const r = await t.req('POST', '/moments', { token: a.token, body: form({ title: 'First date', date: '2025-02-14' }, await jpeg()) });
    expect(r.status).toBe(201);
    expect(r.data).toMatchObject({ title: 'First date', date: '2025-02-14', photo: { width: 1600, height: 800 }, x: 0, y: 0 });
    expect(sentToB()[0]).toMatchObject({ body: 'First date', data: { type: 'moment', momentId: r.data.id } });

    const img = await t.req('GET', `/moments/${r.data.id}/image`, { token: b.token });
    expect(img.headers.get('content-type')).toBe('image/webp');
    expect((await sharp(img.data).metadata()).exif).toBeUndefined();
    expect((await sharp((await t.req('GET', `/moments/${r.data.id}/thumb`, { token: b.token })).data).metadata()).width).toBe(480);

    const plain = await t.req('POST', '/moments', { token: b.token, body: form({ title: 'Engaged', date: '2026-01-01' }) });
    expect(plain.data.photo).toBeNull();
    expect([plain.data.x, plain.data.y]).not.toEqual([0, 0]);
    expect((await t.req('GET', `/moments/${plain.data.id}/image`, { token: a.token })).status).toBe(404);

    const moved = await t.req('PUT', `/moments/${r.data.id}`, { token: b.token, json: { position: { x: -320.5, y: 44 } } });
    expect(moved.data.placedAt > r.data.placedAt).toBe(true);
    expect(moved.data).toMatchObject({ x: -320.5, y: 44, title: 'First date', date: '2025-02-14' });
    const edited = await t.req('PUT', `/moments/${r.data.id}`, { token: a.token, json: { title: 'Our first date', date: '2025-02-13' } });
    expect(edited.data).toMatchObject({ x: -320.5, title: 'Our first date', date: '2025-02-13' });

    const outsider = (await t.couple()).a.token;
    expect((await t.req('GET', `/moments/${r.data.id}/image`, { token: outsider })).status).toBe(404);
    expect((await t.req('PUT', `/moments/${r.data.id}`, { token: outsider, json: { title: 'x' } })).status).toBe(404);
    expect((await t.req('DELETE', `/moments/${r.data.id}`, { token: outsider })).status).toBe(404);

    const [row] = await t.sql`SELECT storage_key FROM moments WHERE id = ${r.data.id}`;
    expect((await t.req('DELETE', `/moments/${r.data.id}`, { token: b.token })).status).toBe(200);
    expect(await t.storage.get(row!.storage_key)).toBeNull();
    expect((await t.req('GET', '/moments', { token: a.token })).data.items).toHaveLength(1);
  });

  it('refuses bad dates and files that are not photos', async () => {
    const { a } = await t.couple();
    expect((await t.req('POST', '/moments', { token: a.token, body: form({ title: 'x', date: 'soon' }) })).status).toBe(400);
    const bad = form({ title: 'x', date: '2026-01-01' }, Buffer.from('not an image'));
    expect((await t.req('POST', '/moments', { token: a.token, body: bad })).status).toBe(415);
  });
});

describe('chat', () => {
  it('delivers once even when retried, counts unread, and shows seen', async () => {
    const { a, b, sentToB } = await withPush();
    const id = randomUUID();
    expect((await t.req('POST', '/messages', { token: a.token, json: { id, text: 'وحشتيني' } })).status).toBe(201);
    expect((await t.req('POST', '/messages', { token: a.token, json: { id, text: 'وحشتيني' } })).status).toBe(200);
    expect(sentToB().filter((p) => p.title)).toHaveLength(1);
    expect(sentToB()[0]).toMatchObject({ body: 'وحشتيني', channelId: 'chat_v1', data: { type: 'chat', messageId: id } });

    expect((await t.req('GET', '/live', { token: b.token })).data.unread).toBe(1);
    expect((await t.req('GET', '/live', { token: a.token })).data.unread).toBe(0);
    const page = (await t.req('GET', '/messages', { token: b.token })).data;
    expect(page.items).toEqual([expect.objectContaining({ id, fromMe: false, text: 'وحشتيني', photo: null })]);
    expect((await t.req('GET', '/messages', { token: a.token })).data.partnerReadAt).toBeNull();

    await t.req('PUT', '/messages/read', { token: b.token });
    expect((await t.req('GET', '/live', { token: b.token })).data.unread).toBe(0);
    const seen = (await t.req('GET', '/messages', { token: a.token })).data;
    expect(seen.partnerReadAt >= seen.items[0].createdAt).toBe(true);
    // Opening the chat says it in the same go as fetching.
    const next = randomUUID();
    await t.req('POST', '/messages', { token: a.token, json: { id: next, text: 'and?' } });
    await t.req('GET', '/messages?here=1', { token: b.token });
    expect((await t.req('GET', '/live', { token: b.token })).data.unread).toBe(1);
    await t.req('GET', '/messages?here=1&read=1', { token: b.token });
    expect((await t.req('GET', '/live', { token: b.token })).data.unread).toBe(0);
    const again = (await t.req('GET', '/messages', { token: a.token })).data;
    expect(again.partnerReadAt >= again.items[0].createdAt).toBe(true);
    // Someone else's id can't be taken over.
    expect((await t.req('POST', '/messages', { token: b.token, json: { id, text: 'hi' } })).status).toBe(409);
  });

  it('sends photos, pages back, and only the sender can delete', async () => {
    const { a, b } = await t.couple();
    const outsider = (await t.couple()).a.token;
    const id = randomUUID();
    const sent = await t.req('POST', '/messages/photo', { token: a.token, body: form({ id }, await jpeg(900, 1200)) });
    expect(sent.status).toBe(201);
    expect(sent.data.photo).toEqual({ width: 900, height: 1200 });
    const retry = await t.req('POST', '/messages/photo', { token: a.token, body: form({ id }, await jpeg(900, 1200)) });
    expect(retry.status).toBe(200);
    expect((await t.req('GET', `/messages/${id}/image`, { token: b.token })).status).toBe(200);
    expect((await t.req('GET', `/messages/${id}/image`, { token: outsider })).status).toBe(404);

    for (const text of ['1', '2', '3']) await t.req('POST', '/messages', { token: b.token, json: { id: randomUUID(), text } });
    const first = (await t.req('GET', '/messages?limit=2', { token: a.token })).data;
    expect(first.items.map((m: any) => m.text)).toEqual(['3', '2']);
    const rest = (await t.req('GET', `/messages?limit=2&before=${first.nextCursor}`, { token: a.token })).data;
    expect(rest.items.map((m: any) => m.text ?? 'photo')).toEqual(['1', 'photo']);
    expect(rest.nextCursor).toBeNull();

    expect((await t.req('DELETE', `/messages/${id}`, { token: b.token })).status).toBe(403);
    const [row] = await t.sql`SELECT storage_key FROM messages WHERE id = ${id}`;
    expect((await t.req('DELETE', `/messages/${id}`, { token: a.token })).status).toBe(200);
    expect(await t.storage.get(row!.storage_key)).toBeNull();
  });

  it('needs a partner', async () => {
    const loner = await t.signup();
    for (const path of ['/messages', '/moments', '/todos', '/live']) {
      expect((await t.req('GET', path, { token: loner.token })).status).toBe(403);
    }
  });
});

it('deleting an account removes what it added, including photo files, and keeps the partner’s', async () => {
  const { a, b } = await t.couple();
  const photo = await t.req('POST', '/moments', { token: a.token, body: form({ title: 'Mine', date: '2026-01-01' }, await jpeg(300, 300)) });
  await t.req('POST', '/moments', { token: b.token, body: form({ title: 'Theirs', date: '2026-01-01' }) });
  await t.req('POST', '/messages', { token: a.token, json: { id: randomUUID(), text: 'mine' } });
  await t.req('POST', '/messages', { token: b.token, json: { id: randomUUID(), text: 'theirs' } });
  const [row] = await t.sql`SELECT storage_key FROM moments WHERE id = ${photo.data.id}`;
  expect((await t.req('DELETE', '/me', { token: a.token, json: { password: a.password } })).status).toBe(200);
  expect(await t.storage.get(row!.storage_key)).toBeNull();
  const left = await t.sql`
    SELECT title AS what FROM moments WHERE couple_id = ${b.user.coupleId ?? (await t.req('GET', '/me', { token: b.token })).data.coupleId}
    UNION ALL SELECT body FROM messages WHERE sender_user_id = ${b.user.id}`;
  expect(left.map((r) => r.what).sort()).toEqual(['Theirs', 'theirs']);
});

describe('saved messages and card colors', () => {
  it('keeps a message only in your own list, in the order you saved them', async () => {
    const { a, b } = await t.couple();
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    for (const id of ids) await t.req('POST', '/messages', { token: a.token, json: { id, text: `m ${id}` } });
    const save = (id: string, saved: boolean, token = b.token) => t.req('PUT', `/messages/${id}/saved`, { token, json: { saved } });
    for (const i of [1, 0, 2, 0]) expect((await save(ids[i]!, true)).data.saved).toBe(true);
    const list = async (q = '', token = b.token) => (await t.req('GET', `/messages/saved${q}`, { token })).data;
    expect((await list()).items.map((m: { id: string }) => m.id)).toEqual([ids[2], ids[0], ids[1]]);
    const first = await list('?limit=2');
    expect(first.nextCursor).toBe(ids[0]);
    expect((await list(`?limit=2&before=${first.nextCursor}`)).items.map((m: { id: string }) => m.id)).toEqual([ids[1]]);
    expect((await list('', a.token)).items).toEqual([]);
    const chat = (await t.req('GET', '/messages', { token: a.token })).data.items;
    expect(chat.every((m: { saved: boolean }) => !m.saved)).toBe(true);

    await save(ids[2]!, false);
    await t.req('DELETE', `/messages/${ids[0]}`, { token: a.token });
    expect((await list()).items.map((m: { id: string }) => m.id)).toEqual([ids[1]]);
    const other = await t.couple();
    expect((await save(ids[1]!, true, other.a.token)).status).toBe(404);
  });

  it('remembers the color of a card', async () => {
    const { a } = await t.couple();
    const form = new FormData();
    for (const [k, v] of Object.entries({ title: 'Us', date: '2026-01-02', color: '#E1ECFB' })) form.append(k, v);
    const { data: card, status } = await t.req('POST', '/moments', { token: a.token, body: form });
    expect([status, card.color]).toEqual([201, '#E1ECFB']);
    const put = (json: unknown) => t.req('PUT', `/moments/${card.id}`, { token: a.token, json });
    expect((await put({ title: 'We' })).data.color).toBe('#E1ECFB');
    expect((await put({ color: '#111111' })).data.color).toBe('#111111');
    expect((await put({ color: 'red' })).status).toBe(400);
  });
});
