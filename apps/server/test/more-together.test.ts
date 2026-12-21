import { REACTIONS } from '@lockheart/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { announceOpened } from '../src/open-later';
import { QUESTIONS, questionFor } from '../src/questions';
import { makeTestApp, type TestCtx } from './helpers';

let t: TestCtx;
beforeAll(async () => {
  t = await makeTestApp();
});
afterAll(() => t.close());

const jpeg = (width = 600, height = 400) =>
  sharp({ create: { width, height, channels: 3, background: '#88aaff' } }).jpeg().toBuffer();

function form(fields: Record<string, string>, image?: Buffer) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  if (image) f.append('image', new Blob([new Uint8Array(image)], { type: 'image/jpeg' }), 'photo.jpg');
  return f;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function withPush() {
  const pair = await t.couple();
  const to = `ExponentPushToken[${randomUUID()}]`;
  await t.req('PUT', '/me/push-token', { token: pair.b.token, json: { token: to } });
  t.pusher.sent = [];
  return { ...pair, sentToB: () => t.pusher.sent.filter((p) => p.to === to) };
}
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
const day = (offset = 0) => iso(offset * 86_400_000).slice(0, 10);

describe('open-when drawings', () => {
  it('stay secret until their time, then land once, on top', async () => {
    const { a, b, sentToB } = await withPush();
    const openAt = iso(3 * 86_400_000);
    const { data: d, status } = await t.upload(a.token, undefined, { openAt });
    expect(status).toBe(201);
    expect(d.opensAt).toBe(openAt);
    const later = await t.upload(a.token);
    expect(later.data.opensAt).toBeNull();
    await announceOpened(t.deps);
    expect(sentToB().map((p) => p.data)).toEqual([{ type: 'drawing', drawingId: later.data.id }]);

    // The sender sees it waiting; the partner can't find it anywhere.
    const listOf = async (token: string) => (await t.req('GET', '/drawings', { token })).data.items.map((x: any) => x.id);
    expect(await listOf(a.token)).toEqual([d.id, later.data.id]);
    expect(await listOf(b.token)).toEqual([later.data.id]);
    expect((await t.req('GET', '/drawings/latest', { token: b.token })).data.drawing.id).toBe(later.data.id);
    for (const path of ['', '/image', '/thumb']) {
      expect((await t.req('GET', `/drawings/${d.id}${path}`, { token: b.token })).status).toBe(404);
      expect((await t.req('GET', `/drawings/${d.id}${path}`, { token: a.token })).status).toBe(200);
    }
    for (const [method, path] of [['POST', 'resend'], ['PUT', 'love']] as const) {
      expect((await t.req(method, `/drawings/${d.id}/${path}`, { token: b.token, json: { loved: true } })).status).toBe(404);
    }
    expect((await t.req('DELETE', `/drawings/${d.id}`, { token: b.token })).status).toBe(404);

    // Its moment comes.
    t.pusher.sent = [];
    await t.sql`UPDATE drawings SET open_at = now(), created_at = now(), sent_at = now() WHERE id = ${d.id}`;
    await Promise.all([announceOpened(t.deps), announceOpened(t.deps)]);
    expect(sentToB().map((p) => [p.data.type, !!p.title])).toEqual([['drawing', false], ['opened', true]]);
    expect(await listOf(b.token)).toEqual([d.id, later.data.id]);
    const latest = (await t.req('GET', '/drawings/latest', { token: b.token })).data.drawing;
    expect(latest).toMatchObject({ id: d.id, opensAt: null });
  });

  it('can be sent early or deleted, and need a time ahead', async () => {
    const { a, b, sentToB } = await withPush();
    const early = (await t.upload(a.token, undefined, { openAt: iso(86_400_000) })).data;
    expect((await t.req('POST', `/drawings/${early.id}/resend`, { token: a.token })).status).toBe(200);
    expect((await t.req('GET', '/drawings/latest', { token: b.token })).data.drawing.id).toBe(early.id);
    expect(Date.parse((await t.req('GET', `/drawings/${early.id}`, { token: b.token })).data.createdAt)).toBeLessThanOrEqual(Date.now());

    const gone = (await t.upload(a.token, undefined, { openAt: iso(86_400_000) })).data;
    expect((await t.req('DELETE', `/drawings/${gone.id}`, { token: a.token })).status).toBe(200);
    await t.sql`UPDATE drawings SET open_at = now() WHERE id = ${gone.id}`;
    t.pusher.sent = [];
    await announceOpened(t.deps);
    expect(sentToB()).toEqual([]);

    for (const openAt of [iso(-60_000), iso(10 * 366 * 86_400_000), 'tomorrow']) {
      expect((await t.upload(a.token, undefined, { openAt })).status).toBe(400);
    }
  });
});

describe('chat replies and reactions', () => {
  it('replies point at the message, only within the couple, and survive its deletion', async () => {
    const { a, b } = await t.couple();
    const other = await t.couple();
    const send = (token: string, text: string, replyTo?: string) =>
      t.req('POST', '/messages', { token, json: { id: randomUUID(), text, replyTo } });
    const first = (await send(a.token, 'Dinner at eight?')).data;
    expect(first).toMatchObject({ replyTo: null, reactions: { mine: null, theirs: null } });
    const reply = await send(b.token, 'Yes!', first.id);
    expect(reply.data.replyTo).toEqual({ id: first.id, fromMe: false, text: 'Dinner at eight?' });
    const photo = await t.req('POST', '/messages/photo', { token: a.token, body: form({ id: randomUUID(), replyTo: reply.data.id }, await jpeg()) });
    expect(photo.data.replyTo).toEqual({ id: reply.data.id, fromMe: false, text: 'Yes!' });
    expect((await send(b.token, 'Nice', photo.data.id)).data.replyTo).toEqual({ id: photo.data.id, fromMe: false, text: null });
    expect((await send(other.a.token, 'Hm', first.id)).data.replyTo).toBeNull();

    await t.req('DELETE', `/messages/${first.id}`, { token: a.token });
    const items = (await t.req('GET', '/messages', { token: a.token })).data.items;
    expect(items.map((m: any) => [m.text, m.replyTo?.text ?? null])).toEqual([['Nice', null], [null, 'Yes!'], ['Yes!', null]]);
  });

  it('you can edit your own text, quietly, and quotes follow', async () => {
    const { a, b, sentToB } = await withPush();
    const outsider = (await t.couple()).a.token;
    const id = randomUUID();
    const sent = await t.req('POST', '/messages', { token: a.token, json: { id, text: 'Diner at 8' } });
    expect(sent.data.edited).toBe(false);
    await t.req('POST', '/messages', { token: b.token, json: { id: randomUUID(), text: 'Ok', replyTo: id } });
    t.pusher.sent = [];
    const edit = (token: string, text: string) => t.req('PUT', `/messages/${id}`, { token, json: { text } });
    expect((await edit(a.token, 'Diner at 8')).data.edited).toBe(false); // nothing changed
    expect((await edit(a.token, 'Dinner at 8')).data).toMatchObject({ text: 'Dinner at 8', edited: true, createdAt: sent.data.createdAt });
    const items = (await t.req('GET', '/messages', { token: b.token })).data.items;
    expect(items[0].replyTo.text).toBe('Dinner at 8');
    expect(items[1]).toMatchObject({ text: 'Dinner at 8', edited: true });
    expect(sentToB()).toEqual([]);

    expect((await edit(b.token, 'x')).status).toBe(403);
    expect((await edit(outsider, 'x')).status).toBe(404);
    expect((await edit(a.token, '  ')).status).toBe(400);
    const photo = randomUUID();
    await t.req('POST', '/messages/photo', { token: a.token, body: form({ id: photo }, await jpeg()) });
    expect((await t.req('PUT', `/messages/${photo}`, { token: a.token, json: { text: 'x' } })).status).toBe(400);

    // With a caption, that's the text: it can be changed too.
    const captioned = randomUUID();
    const withWords = await t.req('POST', '/messages/photo', { token: a.token, body: form({ id: captioned, text: '  Us  ' }, await jpeg()) });
    expect(withWords.data).toMatchObject({ text: 'Us', photo: { width: expect.any(Number) } });
    expect(sentToB().map((m) => m.body)).toContain('Photo: Us');
    expect((await t.req('PUT', `/messages/${captioned}`, { token: a.token, json: { text: 'Us two' } })).data.text).toBe('Us two');
    const long = form({ id: randomUUID(), text: 'x'.repeat(5000) }, await jpeg());
    expect((await t.req('POST', '/messages/photo', { token: a.token, body: long })).status).toBe(400);
  });

  it('one reaction each, announced once, and only your couple', async () => {
    const { a, b, sentToB } = await withPush();
    const outsider = (await t.couple()).a.token;
    const id = randomUUID();
    await t.req('POST', '/messages', { token: b.token, json: { id, text: 'I miss you' } });
    const react = (token: string, reaction: string | null) => t.req('PUT', `/messages/${id}/reaction`, { token, json: { reaction } });
    expect((await react(a.token, 'heart')).data.reactions).toEqual({ mine: 'heart', theirs: null });
    expect((await react(a.token, 'missing')).data.reactions).toEqual({ mine: 'missing', theirs: null });
    expect(sentToB()).toEqual([expect.objectContaining({ body: 'Reacted to “I miss you”', data: { type: 'chat', messageId: id } })]);
    expect((await react(b.token, 'overjoyed')).data.reactions).toEqual({ mine: 'overjoyed', theirs: 'missing' });
    expect((await react(a.token, null)).data.reactions).toEqual({ mine: null, theirs: 'overjoyed' });
    expect((await react(a.token, 'nope')).status).toBe(400);
    expect((await react(outsider, 'heart')).status).toBe(404);
    expect((await t.req('DELETE', `/messages/${id}`, { token: b.token })).status).toBe(200);
  });
});

it('a board photo can be added, replaced and removed, and old files go away', async () => {
  const { a, b } = await t.couple();
  const outsider = (await t.couple()).a.token;
  const card = (await t.req('POST', '/moments', { token: a.token, body: form({ title: 'Trip', date: '2026-01-01' }) })).data;
  const put = async (token: string, image?: Buffer) => t.req('PUT', `/moments/${card.id}/photo`, { token, body: form({}, image) });
  const key = async () => (await t.sql`SELECT storage_key FROM moments WHERE id = ${card.id}`)[0]!.storage_key as string | null;

  const one = await put(b.token, await jpeg(600, 400));
  expect(one.data.photo).toMatchObject({ width: 600, height: 400 });
  const oldKey = (await key())!;
  const two = await put(a.token, await jpeg(300, 500));
  expect(two.data).toMatchObject({ title: 'Trip', x: card.x, y: card.y, photo: { width: 300, height: 500 } });
  expect(two.data.photo.version).not.toBe(one.data.photo.version);
  expect(await t.storage.get(oldKey)).toBeNull();
  expect((await t.req('GET', `/moments/${card.id}/image`, { token: b.token })).status).toBe(200);

  expect((await put(outsider, await jpeg())).status).toBe(404);
  expect((await put(a.token)).status).toBe(400);
  expect((await put(a.token, Buffer.from('nope'))).status).toBe(415);
  const newKey = (await key())!;
  expect((await t.req('DELETE', `/moments/${card.id}/photo`, { token: a.token })).data.photo).toBeNull();
  expect(await t.storage.get(newKey)).toBeNull();
  expect((await t.req('GET', `/moments/${card.id}/image`, { token: b.token })).status).toBe(404);
});

describe('chat marks and presence', () => {
  it('goes from sent to arrived to seen', async () => {
    const { a, b, sentToB } = await withPush();
    const id = randomUUID();
    const { createdAt } = (await t.req('POST', '/messages', { token: a.token, json: { id, text: 'Hi' } })).data;
    expect(sentToB().map((p) => [p.data.type, p.priority, !!p.title])).toEqual([['chat', 'high', true]]);
    // The phone said nothing, so its app is asked to.
    await sleep(400);
    expect(sentToB().slice(1).map((p) => [p.data.type, p.priority, !!p.title])).toEqual([['arrived', 'normal', false]]);
    const marks = async () => {
      const { partnerDeliveredAt, partnerReadAt } = (await t.req('GET', '/messages', { token: a.token })).data;
      return [!!partnerDeliveredAt && partnerDeliveredAt >= createdAt, !!partnerReadAt && partnerReadAt >= createdAt];
    };
    expect(await marks()).toEqual([false, false]);
    expect((await t.req('PUT', '/messages/arrived', { token: b.token })).status).toBe(200);
    expect(await marks()).toEqual([true, false]);
    await t.req('PUT', '/messages/read', { token: b.token });
    expect(await marks()).toEqual([true, true]);

    // A newer one hasn't arrived yet; the open app reports it by itself.
    const next = (await t.req('POST', '/messages', { token: a.token, json: { id: randomUUID(), text: 'There?' } })).data;
    const delivered = async () => (await t.req('GET', '/messages', { token: a.token })).data.partnerDeliveredAt;
    expect((await delivered()) >= next.createdAt).toBe(false);
    await t.req('GET', '/live', { token: b.token });
    expect((await delivered()) >= next.createdAt).toBe(true);
  });

  it('arrives with the code from the notification, without a login', async () => {
    const { a, b, sentToB } = await withPush();
    const say = async (text: string) => (await t.req('POST', '/messages', { token: a.token, json: { id: randomUUID(), text } })).data;
    const delivered = async () => (await t.req('GET', '/messages', { token: a.token })).data.partnerDeliveredAt;
    const first = await say('One');
    const second = await say('Two');
    const [one, two] = sentToB().map((p) => p.data.receipt as string);
    expect(one).toMatch(/^[\w-]{24}$/);
    expect(two).not.toBe(one);

    // Only up to the message it came with, and a late one never takes a check back.
    expect((await t.req('POST', `/arrived/${one}`)).status).toBe(200);
    expect(await delivered()).toBe(first.createdAt);
    expect((await t.req('POST', `/arrived/${two}`)).status).toBe(200);
    expect((await t.req('POST', `/arrived/${one}`)).status).toBe(200);
    expect(await delivered()).toBe(second.createdAt);
    expect((await t.req('POST', `/arrived/${'x'.repeat(24)}`)).status).toBe(404);

    // Nothing left to ask, so the app isn't woken up.
    await sleep(400);
    expect(sentToB().map((p) => p.data.type)).toEqual(['chat', 'chat']);

    // A reaction is no message: no code. And after leaving, an old code does nothing.
    const { id } = (await t.req('POST', '/messages', { token: b.token, json: { id: randomUUID(), text: 'Hey' } })).data;
    expect((await t.req('PUT', `/messages/${id}/reaction`, { token: a.token, json: { reaction: REACTIONS[0] } })).status).toBe(200);
    expect(sentToB()).toHaveLength(3);
    expect(sentToB().at(-1)!.data.receipt).toBeUndefined();
    await say('Three');
    const three = sentToB().at(-1)!.data.receipt;
    await t.req('POST', '/pair/leave', { token: b.token });
    await t.req('POST', `/arrived/${three}`);
    const [row] = await t.sql`SELECT couple_id, chat_delivered_at FROM users WHERE id = ${b.user.id}`;
    expect([row!.couple_id, row!.chat_delivered_at]).toEqual([null, null]);
  });

  it('knows when you are both in the chat', async () => {
    const { a, b, sentToB } = await withPush();
    const here = async (token: string, q = '?here=1') => (await t.req('GET', `/messages${q}`, { token })).data.partnerHere;
    expect(await here(a.token)).toBe(false);
    expect(await here(b.token)).toBe(true);
    expect(await here(a.token)).toBe(true);
    // No need to ask a phone that's looking at the chat.
    await t.req('POST', '/messages', { token: a.token, json: { id: randomUUID(), text: 'Hi' } });
    expect(sentToB().map((p) => p.data.type)).toEqual(['chat']);
    await t.req('PUT', '/messages/away', { token: b.token });
    expect(await here(a.token)).toBe(false);
    expect(await here(b.token, '')).toBe(true); // looking without being in the chat
    expect(await here(a.token)).toBe(false);
  });
});

describe('question of the day', () => {
  it('shows the other answer only after yours, then locks both', async () => {
    const { a, b, sentToB } = await withPush();
    const today = day();
    const get = async (token: string) => (await t.req('GET', `/question?day=${today}`, { token })).data;
    const answer = (token: string, text: string, d = today) => t.req('PUT', '/question', { token, json: { day: d, answer: text } });

    const start = await get(a.token);
    expect(start).toMatchObject({ day: today, mine: null, theirs: null, partnerAnswered: false });
    expect((await get(b.token)).question).toBe(start.question);

    await answer(a.token, 'Coffe');
    expect((await answer(a.token, 'Coffee with you')).data).toMatchObject({ mine: 'Coffee with you', partnerAnswered: false });
    expect(sentToB()).toHaveLength(1);
    expect(sentToB()[0]).toMatchObject({ body: start.question, data: { type: 'question' } });
    expect(JSON.stringify(sentToB())).not.toContain('Coffe');
    expect(await get(b.token)).toMatchObject({ mine: null, theirs: null, partnerAnswered: true });
    expect((await t.req('GET', '/question/past', { token: b.token })).data.items).toEqual([]);

    expect((await answer(b.token, 'The rain')).data).toMatchObject({ mine: 'The rain', theirs: 'Coffee with you' });
    expect((await get(a.token)).theirs).toBe('The rain');
    expect((await answer(a.token, 'Something else')).status).toBe(409);
    expect((await answer(a.token, 'Coffee with you')).status).toBe(200); // a retry
    expect((await t.req('GET', '/question/past', { token: a.token })).data.items).toEqual([
      { day: today, question: start.question, mine: 'Coffee with you', theirs: 'The rain', saved: false },
    ]);


    expect((await answer(a.token, 'x', day(5))).status).toBe(400);
    expect((await answer(a.token, '  ')).status).toBe(400);
    const loner = await t.signup();
    expect((await t.req('GET', `/question?day=${today}`, { token: loner.token })).status).toBe(403);
  });

  it('keeps every day you both answered, page by page, and your favorites', async () => {
    const { a, b } = await t.couple();
    const coupleId = (await t.req('GET', '/me', { token: a.token })).data.coupleId;
    const add = (d: string, userId: string, text: string) =>
      t.sql`INSERT INTO answers (couple_id, user_id, day, question, body) VALUES (${coupleId}, ${userId}, ${d}, 'Q', ${text})`;
    for (let i = 1; i <= 5; i++) {
      await add(`2026-01-0${i}`, a.user.id, `a${i}`);
      if (i !== 3) await add(`2026-01-0${i}`, b.user.id, `b${i}`); // the 3rd was ignored
    }
    const past = async (q = '') => (await t.req('GET', `/question/past${q}`, { token: b.token })).data;
    const save = (token: string, d: string, saved: boolean) => t.req('PUT', `/question/${d}/saved`, { token, json: { saved } });
    const one = await past('?limit=3');
    expect(one).toMatchObject({ total: 4, savedTotal: 0, nextBefore: '2026-01-02' });
    expect(one.items.map((x: any) => x.mine)).toEqual(['b5', 'b4', 'b2']);
    const two = await past(`?limit=3&before=${one.nextBefore}`);
    expect(two.items.map((x: any) => x.day)).toEqual(['2026-01-01']);
    expect(two.nextBefore).toBeNull();

    expect((await save(a.token, '2026-01-02', true)).status).toBe(200);
    expect((await save(a.token, '2026-01-02', true)).status).toBe(200);
    expect((await save(a.token, '2026-01-03', true)).status).toBe(404);
    for (const d of ['nope', '2026-02-31', '2026-13-01']) expect((await save(a.token, d, true)).status).toBe(404);
    expect(await past('?saved=1')).toMatchObject({ savedTotal: 1, items: [{ day: '2026-01-02', saved: true }] });
    await save(b.token, '2026-01-02', false);
    expect((await past('?saved=1')).items).toEqual([]);
  });

  it('brings a new one every day until the list is through', () => {
    const couple = randomUUID();
    const seen = new Set(QUESTIONS.map((_, i) => questionFor(couple, new Date(Date.UTC(2026, 11, 20 + i)).toISOString().slice(0, 10))));
    expect(seen.size).toBe(QUESTIONS.length);
    expect(new Set(QUESTIONS).size).toBe(QUESTIONS.length);
  });
});
