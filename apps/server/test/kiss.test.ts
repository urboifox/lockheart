import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { serve, type ServerType } from '@hono/node-server';
import type { TouchEvent } from '@lockheart/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket, { WebSocketServer } from 'ws';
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

async function open(token: string) {
  const ws = new WebSocket(url, { headers: { authorization: `Bearer ${token}` } });
  const got: TouchEvent[] = [];
  ws.on('message', (d) => got.push(JSON.parse(String(d))));
  const closed = new Promise<number>((r) => ws.on('close', r));
  await new Promise((ok, no) => ws.on('open', ok).on('error', no));
  return { ws, got, closed, say: (m: unknown) => ws.send(JSON.stringify(m)) };
}
const kisses = (got: TouchEvent[]) => got.filter((e) => e.type === 'kiss').length;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('touch', () => {
  it('shows each finger on the other phone and kisses when they meet', async () => {
    const { a, b } = await t.couple();
    const one = await open(a.token);
    await vi.waitFor(() => expect(one.got).toEqual([{ type: 'partner', here: false }]));
    const two = await open(b.token);
    await vi.waitFor(() => expect(one.got.at(-1)).toEqual({ type: 'partner', here: true }));
    await vi.waitFor(() =>
      expect(two.got).toEqual([
        { type: 'partner', here: true },
        { type: 'keep', keep: false },
      ]),
    );

    one.say({ at: { x: 0.5, y: 0.5 } });
    await vi.waitFor(() => expect(two.got.at(-1)).toEqual({ type: 'touch', at: { x: 0.5, y: 0.5 } }));
    two.say({ at: { x: 0.1, y: 0.1 } });
    await wait(350);
    expect(kisses(one.got)).toBe(0);

    two.say({ at: { x: 0.55, y: 0.52 } });
    await vi.waitFor(() => expect([kisses(one.got), kisses(two.got)]).toEqual([1, 1]));
    // Staying together is one kiss; lifting and coming back is another.
    two.say({ at: { x: 0.52, y: 0.5 } });
    await wait(350);
    expect(kisses(one.got)).toBe(1);
    two.say({ at: null });
    await vi.waitFor(() => expect(one.got.at(-1)).toEqual({ type: 'touch', at: null }));
    two.say({ at: { x: 0.5, y: 0.5 } });
    await vi.waitFor(() => expect(kisses(one.got)).toBe(2));

    // Nonsense is ignored, and doesn't end the connection.
    one.say({ at: { x: 7, y: 0 } });
    one.ws.send('hello');
    one.say({});
    two.ws.close();
    await vi.waitFor(() => expect(one.got.at(-1)).toEqual({ type: 'partner', here: false }));
    expect(one.ws.readyState).toBe(WebSocket.OPEN);
    one.ws.close();
  });

  it('passes on several fingers with their shapes, and any two of them can kiss', async () => {
    const { a, b } = await t.couple();
    const one = await open(a.token);
    const two = await open(b.token);
    const hand = { x: 0.1, y: 0.1, id: 0, s: [0.05, 0.12, -1.2], more: [{ x: 0.8, y: 0.8, id: 1 }, { x: 0.5, y: 0.2, id: 2, s: [0.05, 0.05, null] }] };
    one.say({ at: hand });
    await vi.waitFor(() => expect(two.got.at(-1)).toEqual({ type: 'touch', at: hand }));
    two.say({ at: { x: 0.4, y: 0.5 } });
    await wait(350);
    expect(kisses(one.got)).toBe(0);
    // Close to the second finger, far from the first.
    two.say({ at: { x: 0.78, y: 0.79 } });
    await vi.waitFor(() => expect([kisses(one.got), kisses(two.got)]).toEqual([1, 1]));
    // Too many is nonsense.
    const before = two.got.length;
    one.say({ at: { x: 0.1, y: 0.1, more: Array(9).fill({ x: 0.5, y: 0.5 }) } });
    one.say({ at: null });
    await vi.waitFor(() => expect(two.got.slice(before)).toEqual([{ type: 'touch', at: null }]));
    one.ws.close();
    two.ws.close();
  });

  it('lets one draw while the other keeps a finger down, without kissing', async () => {
    const { a, b } = await t.couple();
    const one = await open(a.token);
    one.say({ draw: true });
    one.say({ at: { x: 0.5, y: 0.5 } });
    await wait(60);
    // Coming in later, you know right away that it's a line.
    const two = await open(b.token);
    await vi.waitFor(() =>
      expect(two.got).toEqual([
        { type: 'partner', here: true },
        { type: 'keep', keep: false },
        { type: 'mode', draw: true },
        { type: 'touch', at: { x: 0.5, y: 0.5 } },
      ]),
    );
    two.say({ at: { x: 0.5, y: 0.5 } });
    await wait(350);
    expect(kisses(one.got) + kisses(two.got)).toBe(0);
    // Only yours changed, not your partner's.
    expect(one.got.filter((e) => e.type === 'mode')).toEqual([]);

    one.say({ draw: false });
    await vi.waitFor(() => expect(two.got.at(-1)).toEqual({ type: 'mode', draw: false }));
    one.say({ at: { x: 0.5, y: 0.5 } });
    await vi.waitFor(() => expect([kisses(one.got), kisses(two.got)]).toEqual([1, 1]));
    for (const x of [one, two]) x.ws.close();
  });

  it('lets lines stay for both, also for whoever comes back, until one of them says so', async () => {
    const { a, b } = await t.couple();
    const one = await open(a.token);
    const two = await open(b.token);
    one.say({ keep: true });
    await vi.waitFor(() => expect([one.got.at(-1), two.got.at(-1)]).toEqual(Array(2).fill({ type: 'keep', keep: true })));
    one.say({ ink: { n: 1, a: 2, p: [0, 0, 0] } });
    one.say({ ink: { n: 1, a: 2, p: [10, 10, 40], end: true } });
    two.say({ ink: { n: 1, a: 2.2, p: [5, 5, 0], end: true } });
    await vi.waitFor(() => expect(one.got.at(-1)).toMatchObject({ type: 'ink', ink: { n: 1, a: 2.2 } }));

    two.ws.close();
    await vi.waitFor(() => expect(one.got.at(-1)).toEqual({ type: 'partner', here: false }));
    const back = await open(b.token);
    await vi.waitFor(() => expect(back.got.filter((e) => e.type === 'ink')).toHaveLength(2));
    expect(back.got).toContainEqual({ type: 'keep', keep: true });
    expect(back.got).toContainEqual({ type: 'ink', ink: { n: 1, a: 2, p: [0, 0, 0, 10, 10, 40], end: true }, again: true, mine: false });
    expect(back.got).toContainEqual({ type: 'ink', ink: { n: 1, a: 2.2, p: [5, 5, 0], end: true }, again: true, mine: true });

    back.say({ keep: false });
    await vi.waitFor(() => expect(one.got.at(-1)).toEqual({ type: 'keep', keep: false }));
    // Cleared: nothing comes back the next time.
    back.ws.close();
    await vi.waitFor(() => expect(one.got.at(-1)).toEqual({ type: 'partner', here: false }));
    one.say({ keep: true });
    const again = await open(b.token);
    await vi.waitFor(() => expect(again.got).toContainEqual({ type: 'keep', keep: true }));
    expect(again.got.filter((e) => e.type === 'ink')).toEqual([]);
    for (const x of [one, again]) x.ws.close();
  });

  it('passes lines on point by point, only to the partner, and drops broken ones', async () => {
    const { a, b } = await t.couple();
    const one = await open(a.token);
    const two = await open(b.token);
    const ink = { n: 7, a: 2.1, p: Array.from({ length: 80 }, (_, i) => [-5000 + i, 9000 - i, i * 8]).flat() };
    one.say({ ink: { ...ink, p: [...ink.p, 1, 2, 3] } });
    one.say({ ink: { ...ink, a: 0 } });
    one.say({ ink });
    one.say({ ink: { n: 7, a: 2.1, p: [], end: true } });
    await vi.waitFor(() =>
      expect(two.got.filter((e) => e.type === 'ink')).toEqual([
        { type: 'ink', ink },
        { type: 'ink', ink: { n: 7, a: 2.1, p: [], end: true } },
      ]),
    );
    expect(one.got.filter((e) => e.type === 'ink')).toEqual([]);
    for (const x of [one, two]) x.ws.close();
  });

  it('keeps couples apart, needs a partner, and a newer connection takes over', async () => {
    const first = await t.couple();
    const second = await t.couple();
    const a = await open(first.a.token);
    const c = await open(second.a.token);
    c.say({ at: { x: 0.5, y: 0.5 } });
    await wait(80);
    expect(a.got).toEqual([{ type: 'partner', here: false }]);

    const again = await open(first.a.token);
    expect(await a.closed).toBe(4000);
    const b = await open(first.b.token);
    await vi.waitFor(() => expect(again.got.at(-1)).toEqual({ type: 'partner', here: true }));
    for (const x of [again, b, c]) x.ws.close();

    await expect(open('nope')).rejects.toThrow('401');
    await expect(open((await t.signup()).token)).rejects.toThrow(/40\d/);
  });

  it('asks the partner to come, unless they are already there', async () => {
    const { a, b } = await t.couple();
    const to = `ExponentPushToken[${randomUUID()}]`;
    await t.req('PUT', '/me/push-token', { token: b.token, json: { token: to } });
    const calls = () => t.pusher.sent.filter((p) => p.to === to && p.data.type === 'kiss');
    expect((await t.req('POST', '/kiss/call', { token: a.token })).status).toBe(200);
    expect(calls()).toEqual([expect.objectContaining({ title: expect.stringContaining('is reaching for you') })]);
    const there = await open(b.token);
    await vi.waitFor(() => expect(there.got).toHaveLength(1));
    await t.req('POST', '/kiss/call', { token: a.token });
    expect(calls()).toHaveLength(1);
    there.ws.close();
  });
});
