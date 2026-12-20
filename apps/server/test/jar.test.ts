import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { serve, type ServerType } from '@hono/node-server';
import { JAR_SHAKE_MS, type JarEvent } from '@lockheart/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket, { WebSocketServer } from 'ws';
import { findLinks } from '../../mobile/src/lib/links';
import { findMagic } from '../../mobile/src/lib/magic';
import { makeTestApp, type TestCtx } from './helpers';

let t: TestCtx;
let server: ServerType;
let url: string;
beforeAll(async () => {
  t = await makeTestApp();
  await new Promise<void>((ready) => {
    server = serve({ fetch: t.app.fetch, websocket: { server: new WebSocketServer({ noServer: true }) }, port: 0 }, (info: AddressInfo) => {
      url = `ws://127.0.0.1:${info.port}/touch`;
      ready();
    });
  });
});
afterAll(async () => {
  server.close();
  await t.close();
});

async function look(token: string, room = '?room=jar') {
  const ws = new WebSocket(url + room, { headers: { authorization: `Bearer ${token}` } });
  const got: JarEvent[] = [];
  ws.on('message', (d) => got.push(JSON.parse(String(d))));
  await new Promise((ok, no) => ws.on('open', ok).on('error', no));
  return { ws, got, say: (m: unknown) => ws.send(JSON.stringify(m)) };
}
const pops = (got: JarEvent[]) => got.filter((e) => e.type === 'pop');
const state = (here: boolean, ready: boolean, shaking: boolean) => ({ type: 'state', here, ready, shaking });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const slow = { timeout: 5000 };

describe('live chat', () => {
  it('tells your partner right away that you type, send, react and read', async () => {
    const { a, b } = await t.couple();
    const one = await look(a.token, '?room=chat');
    const two = await look(b.token, '?room=chat');
    // Who's here comes in by itself; that has its own test.
    const heard = (w: typeof one) => (w.got as { type: string }[]).filter((e) => e.type !== 'here');
    one.say({ typing: true });
    await vi.waitFor(() => expect(heard(two)).toEqual([{ type: 'typing', typing: true }]));
    const id = randomUUID();
    await t.req('POST', '/messages', { token: a.token, json: { id, text: 'hi' } });
    await vi.waitFor(() => expect(heard(two).at(-1)).toMatchObject({ type: 'message', message: { id, text: 'hi', fromMe: false } }));
    expect(heard(one)).toEqual([]);
    // Fetching tells the sender it arrived, but only the first time.
    await t.req('GET', '/messages', { token: b.token });
    await t.req('GET', '/messages', { token: b.token });
    await vi.waitFor(() => expect(heard(one)).toMatchObject([{ type: 'marks', readAt: null }]));
    await t.req('PUT', '/messages/read', { token: b.token });
    await t.req('PUT', `/messages/${id}/reaction`, { token: b.token, json: { reaction: 'heart' } });
    await vi.waitFor(() => expect(heard(one)).toHaveLength(3));
    expect(heard(one)[1]).toMatchObject({ type: 'marks', readAt: expect.any(String) });
    expect(heard(one)[2]).toEqual({ type: 'changed' });
    one.say({ typing: true });
    await vi.waitFor(() => expect(heard(two).at(-1)).toEqual({ type: 'typing', typing: true }));
    // From writing to talking, and only told once.
    one.say({ typing: true, recording: true });
    one.say({ typing: true, recording: true });
    await vi.waitFor(() => expect(heard(two).at(-1)).toEqual({ type: 'typing', typing: true, recording: true }));
    expect(heard(two).filter((e) => 'recording' in e)).toHaveLength(1);
    one.ws.close();
    await vi.waitFor(() => expect(heard(two).at(-1)).toEqual({ type: 'typing', typing: false }));
    two.ws.close();
  });
});

describe('who is in the chat', () => {
  it('is known at once, and reading over the line marks the messages', async () => {
    const { a, b } = await t.couple();
    const one = await look(a.token, '?room=chat');
    const last = (w: typeof one) => (w.got as unknown[]).at(-1);
    const two = await look(b.token, '?room=chat');
    await vi.waitFor(() => expect(last(one)).toEqual({ type: 'here', here: true, looking: false }));
    two.say({ looking: true });
    await vi.waitFor(() => expect(last(one)).toEqual({ type: 'here', here: true, looking: true }));
    const sent = await t.req('POST', '/messages', { token: a.token, json: { id: randomUUID(), text: 'hi' } });
    two.say({ read: true });
    await vi.waitFor(() => expect(last(one)).toMatchObject({ type: 'marks' }));
    expect((last(one) as { readAt: string }).readAt >= sent.data.createdAt).toBe(true);
    two.ws.close();
    await vi.waitFor(() => expect(last(one)).toEqual({ type: 'here', here: false, looking: false }));
    one.ws.close();
  });
});

describe('love jar', () => {
  it('fills with messages and taps, and opens only when you both hold it', async () => {
    const { a, b } = await t.couple();
    const hearts = async () => (await t.req('GET', '/jar', { token: a.token })).data.hearts;
    expect(await hearts()).toBe(0);
    await t.req('POST', '/messages', { token: a.token, json: { id: randomUUID(), text: 'hi' } });
    await t.req('POST', '/taps', { token: b.token, json: { pattern: 'heartbeat' } });
    const drawing = (await t.upload(a.token)).data;
    expect(await hearts()).toBe(3);
    const [row] = await t.sql`SELECT couple_id FROM users WHERE id = ${a.user.id}`;
    await t.sql`INSERT INTO taps (couple_id, sender_user_id, pattern) SELECT ${row!.couple_id}, ${a.user.id}, 'heartbeat' FROM generate_series(1, 101)`;
    expect(await hearts()).toBe(100);

    // Alone nothing happens, also not through the old way.
    expect((await t.req('POST', '/jar/open', { token: a.token })).status).toBe(409);
    const one = await look(a.token);
    one.say({ ready: true });
    await wait(JAR_SHAKE_MS + 300);
    expect(one.got.every((e) => e.type === 'state' && !e.here && !e.shaking)).toBe(true);

    // Someone in Touch isn't at the jar.
    const touching = await look(b.token, '');
    await wait(60);
    expect(one.got.at(-1)).toEqual(state(false, false, false));
    touching.ws.close();

    const two = await look(b.token);
    await vi.waitFor(() => expect([one.got.at(-1), two.got.at(-1)]).toEqual([state(true, false, false), state(true, true, false)]));
    two.say({ ready: true });
    await vi.waitFor(() => expect([one.got.at(-1), two.got.at(-1)]).toEqual(Array(2).fill(state(true, true, true))));
    // One lets go too early: it calms down, and the time starts over.
    await wait(JAR_SHAKE_MS / 2);
    one.say({ ready: false });
    await vi.waitFor(() => expect(two.got.at(-1)).toEqual(state(true, false, false)));
    await wait(JAR_SHAKE_MS);
    expect(pops(two.got)).toEqual([]);
    one.say({ ready: true });
    await vi.waitFor(() => expect(two.got.at(-1)).toEqual(state(true, true, true)));
    // Gone while it shakes: it stays closed.
    two.ws.close();
    await vi.waitFor(() => expect(one.got.at(-1)).toEqual(state(false, false, false)));
    await wait(JAR_SHAKE_MS + 300);
    expect([pops(one.got).length, await hearts()]).toEqual([0, 100]);

    const back = await look(b.token);
    back.say({ ready: true });
    const pop = { type: 'pop', hearts: 4, opened: 1, memory: { kind: 'drawing', id: drawing.id } };
    await vi.waitFor(() => expect([pops(one.got), pops(back.got)]).toEqual([[pop], [pop]]), slow);
    await vi.waitFor(() => expect(one.got.at(-1)).toEqual(state(true, false, false)));
    expect((await t.req('GET', '/jar', { token: b.token })).data).toEqual({ hearts: 4, opened: 1 });

    // Not full: tapping does nothing but calm down.
    one.say({ ready: true });
    back.say({ ready: true });
    await vi.waitFor(() => expect(one.got.at(-1)).toEqual(state(true, true, true)));
    await vi.waitFor(() => expect(one.got.at(-1)).toEqual(state(true, false, false)), slow);
    expect([pops(one.got).length, (await t.req('GET', '/jar', { token: a.token })).data.opened]).toEqual([1, 1]);
    for (const x of [one, back]) x.ws.close();
  }, 40_000);

  it('asks your partner to come, unless they are already there', async () => {
    const { a, b } = await t.couple();
    const to = `ExponentPushToken[${randomUUID()}]`;
    await t.req('PUT', '/me/push-token', { token: b.token, json: { token: to } });
    const calls = () => t.pusher.sent.filter((p) => p.to === to && p.data.type === 'jar').length;
    expect((await t.req('POST', '/jar/call', { token: a.token })).status).toBe(200);
    expect(calls()).toBe(1);
    const two = await look(b.token);
    await t.req('POST', '/jar/call', { token: a.token });
    expect(calls()).toBe(1);
    two.ws.close();
  });
});

describe('magic words', () => {
  it.each([
    ['love', 'بحبك'],
    ['love', 'بحبككككك اوي'],
    ['love', 'وبحبك كمان'],
    ['love', 'I LOVE YOU!!'],
    ['love', 'love youuuu'],
    ['love', 'بموت فيكي'],
    ['love', 'لاف يو'],
    ['love', 'لاف يوووو يا قلبي'],
    ['miss', 'واحشني'],
    ['miss', 'وحشاني اوي'],
    ['miss', 'مفتقدك'],
    ['miss', 'مفتقداك اوي'],
    ['miss', 'وحشتيني'],
    ['miss', 'وحشتييييني جدا'],
    ['miss', 'I miss you so much'],
    ['miss', 'وَحَشتني'],
    ['night', 'تصبحي علي خير يا قلبي'],
    ['night', 'تصبح على خير'],
    ['night', 'goooood night'],
    ['night', 'gn ❤️'],
    ['morning', 'صباح الخير يا حبيبي'],
    ['morning', 'Good morning'],
    ['kiss', 'بوسة'],
    ['kiss', 'بوسه كبيرة'],
    ['kiss', 'أمواااااه'],
    ['kiss', '😘'],
    ['hug', 'حضن'],
    ['hug', 'need a hug'],
    ['laugh', 'هههههه'],
    ['laugh', 'ههه'],
    ['laugh', 'hahahaha'],
    ['laugh', '😂'],
    ['sad', 'انا زعلانه'],
    ['sad', "I'm sad"],
    ['party', 'الف مبروك'],
    ['party', 'Happy Birthday my love'],
  ])('%s: %s', (magic, text) => expect(findMagic(text)).toBe(magic));
  it.each(['اللهههه', 'ok', 'design', 'family', 'huge', 'haha', 'هو هنا', 'Saad called', '', 'sadly', 'واحد'])('nothing: %s', (text) =>
    expect(findMagic(text)).toBeNull(),
  );
});

describe('links in messages', () => {
  const urls = (text: string) => findLinks(text).flatMap((p) => p.url ?? []);
  it.each([
    ['https://example.com/a?b=c#d', ['https://example.com/a?b=c#d']],
    ['look: https://maps.app.goo.gl/AbC1, nice!', ['https://maps.app.goo.gl/AbC1']],
    ['youtu.be/xyz and WWW.Google.com.', ['https://youtu.be/xyz', 'https://WWW.Google.com']],
    ['شوفي ده https://x.com/a؟ حلو', ['https://x.com/a']],
    ['(https://en.wikipedia.org/wiki/Heart_(symbol))', ['https://en.wikipedia.org/wiki/Heart_(symbol)']],
    ['mail me at fox@example.com', []],
    ['ok.so 3.5.kg see you... wait.what', []],
    ['javascript:alert(1) http:// www.', []],
  ])('%s', (text, found) => {
    expect(urls(text)).toEqual(found);
    expect(findLinks(text).map((p) => p.text).join('')).toBe(text);
  });
});

describe('the live check', () => {
  it('brings the jar, so the open app sees it fill up', async () => {
    const { a, b } = await t.couple();
    const jar = async () => (await t.req('GET', '/live', { token: b.token })).data.jar;
    expect(await jar()).toEqual({ hearts: 0, opened: 0 });
    await t.req('POST', '/messages', { token: a.token, json: { id: randomUUID(), text: 'hi' } });
    expect(await jar()).toEqual({ hearts: 1, opened: 0 });
  });
});
