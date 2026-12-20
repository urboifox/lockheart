import { randomUUID } from 'node:crypto';
import { VOICE_DOTS } from '@lockheart/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeTestApp, type TestCtx } from './helpers';

let t: TestCtx;
beforeAll(async () => {
  t = await makeTestApp();
});
afterAll(() => t.close());

const wave = Array.from({ length: VOICE_DOTS }, (_, i) => (i * 7) % 101);
const sound = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypM4A '), Buffer.alloc(200, 7)]);
function form(fields: Record<string, string> = {}, file = sound) {
  const f = new FormData();
  f.append('image', new Blob([new Uint8Array(file)], { type: 'audio/mp4' }), 'voice.m4a');
  for (const [k, v] of Object.entries({ id: randomUUID(), ms: '12400', wave: JSON.stringify(wave), ...fields })) f.append(k, v);
  return f;
}
const send = (token: string, body = form()) => t.req('POST', '/messages/voice', { token, body });

describe('voice messages', () => {
  it('arrive with their length and shape, and only the two of you can listen', async () => {
    const { a, b } = await t.couple();
    const outsider = (await t.couple()).a.token;
    await t.req('PUT', '/me/push-token', { token: b.token, json: { token: `ExponentPushToken[${b.user.id}]` } });
    const id = randomUUID();
    const sent = await send(a.token, form({ id }));
    expect(sent.status).toBe(201);
    expect(sent.data).toMatchObject({ id, text: null, photo: null, voice: { ms: 12400, wave, played: false } });
    expect(t.pusher.sent.filter((m) => m.to === `ExponentPushToken[${b.user.id}]`).map((m) => m.body)).toContain('Voice message (0:12)');
    // The silent one lets the phone fetch it before you even open the chat.
    expect(t.pusher.sent.filter((m) => m.to === `ExponentPushToken[${b.user.id}]`).map((m) => m.data)).toContainEqual({ type: 'arrived', voiceId: id });
    // The phone tries again after a lost answer: still one message.
    expect((await send(a.token, form({ id }))).status).toBe(200);
    expect((await t.req('GET', '/messages', { token: b.token })).data.items).toHaveLength(1);

    const file = await t.req('GET', `/messages/${id}/voice`, { token: b.token });
    expect([file.status, file.headers.get('content-type')]).toEqual([200, 'audio/mp4']);
    expect(file.data.equals(sound)).toBe(true);
    expect((await t.req('GET', `/messages/${id}/voice`, { token: outsider })).status).toBe(404);
    expect((await t.req('GET', `/messages/${id}/image`, { token: b.token })).status).toBe(404);
  });

  it('shows when the other one listened, and quotes say what it was', async () => {
    const { a, b } = await t.couple();
    const { id } = (await send(a.token)).data;
    expect((await t.req('PUT', `/messages/${id}/played`, { token: a.token })).status).toBe(403);
    expect((await t.req('PUT', `/messages/${id}/played`, { token: b.token })).status).toBe(200);
    expect((await t.req('GET', '/messages', { token: a.token })).data.items[0].voice.played).toBe(true);
    const reply = await t.req('POST', '/messages', { token: b.token, json: { id: randomUUID(), text: 'aww', replyTo: id } });
    expect(reply.data.replyTo).toEqual({ id, fromMe: false, text: null, voice: true });
    expect((await t.req('PUT', `/messages/${reply.data.id}/played`, { token: a.token })).status).toBe(404);
    expect((await t.req('PUT', `/messages/${id}`, { token: a.token, json: { text: 'x' } })).status).toBe(400);
    // Deleting it takes the file along.
    await t.req('DELETE', `/messages/${id}`, { token: a.token });
    expect((await t.req('GET', `/messages/${id}/voice`, { token: b.token })).status).toBe(404);
  });

  it('refuses what is not a recording', async () => {
    const { a } = await t.couple();
    for (const body of [
      form({}, Buffer.from('not a sound at all')),
      form({ ms: '20' }),
      form({ ms: '99999999' }),
      form({ wave: '[1,2,3]' }),
      form({ wave: 'nope' }),
      form({ wave: JSON.stringify(wave.map(() => 500)) }),
      form({ id: 'x' }),
    ])
      expect((await send(a.token, body)).status).toBe(400);
  });
});
