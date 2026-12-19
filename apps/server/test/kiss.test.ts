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

describe('thumb kiss', () => {
  it('shows each finger on the other phone and kisses when they meet', async () => {
    const { a, b } = await t.couple();
    const one = await open(a.token);
    await vi.waitFor(() => expect(one.got).toEqual([{ type: 'partner', here: false }]));
    const two = await open(b.token);
    await vi.waitFor(() => expect(one.got.at(-1)).toEqual({ type: 'partner', here: true }));
    await vi.waitFor(() => expect(two.got).toEqual([{ type: 'partner', here: true }]));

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
    expect(calls()).toEqual([expect.objectContaining({ title: expect.stringContaining('thumb kiss') })]);
    const there = await open(b.token);
    await vi.waitFor(() => expect(there.got).toHaveLength(1));
    await t.req('POST', '/kiss/call', { token: a.token });
    expect(calls()).toHaveLength(1);
    there.ws.close();
  });
});
