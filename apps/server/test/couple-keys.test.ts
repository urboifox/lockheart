import type { KeysInfo } from '@lockheart/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CoupleKeys, type KeyServer, type SavedKeys } from '../../mobile/src/lib/crypt/couple-keys';
import { lockKeys, newCoupleKey, newHello, newKeyPair } from '../../mobile/src/lib/crypt/keys';
import { makeTestApp, type TestCtx } from './helpers';
import { aes } from './node-aes';

let t: TestCtx;
beforeAll(async () => {
  t = await makeTestApp();
});
afterAll(() => t.close());

type Who = { token: string; user: { id: string } };
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

/** A phone with its own storage, talking to the real server. `lie` changes what the server says on the way. */
function phone(me: Who, partner: Who, coupleId: string) {
  const disk: { keys: SavedKeys | null } = { keys: null };
  const call = async (method: string, path: string, json?: unknown) => {
    const r = await t.req(method, path, { token: me.token, json });
    if (r.status >= 400) throw new Error(r.data.error);
    return r.data;
  };
  const p = {
    disk,
    lie: (info: KeysInfo): KeysInfo => info,
    failSave: false,
    start: () => new CoupleKeys(aes, server, store, coupleId, me.user.id, partner.user.id),
  };
  const server: KeyServer = {
    info: async () => p.lie(await call('GET', '/keys')),
    phone: (open) => call('PUT', '/keys/phone', { open }),
    ask: (promise) => call('POST', '/keys/handover', { promise }),
    hello: (hello) => call('PUT', '/keys/handover', hello),
    create: (keys) => call('POST', '/keys', keys),
  };
  const store = {
    load: async () => disk.keys,
    save: async (keys: SavedKeys) => {
      if (p.failSave) throw new Error('app closed');
      disk.keys = structuredClone(keys);
    },
  };
  return p;
}

async function newCouple() {
  const { a, b } = await t.couple();
  const { coupleId } = (await t.req('GET', '/me', { token: a.token })).data;
  return { a, b, coupleId, pa: phone(a, b, coupleId), pb: phone(b, a, coupleId) };
}

/** `needs` asks, `has` answers, both see the digits. */
async function compare(needs: CoupleKeys, has: CoupleKeys) {
  await needs.ask();
  expect(await has.code()).toBeNull();
  const one = await needs.code();
  const two = await has.code();
  expect(one).toMatch(/^\d{6}$/);
  return [one, two];
}
async function join(needs: CoupleKeys, has: CoupleKeys) {
  const [one, two] = await compare(needs, has);
  expect(one).toBe(two);
  await has.handOver();
  expect(await needs.accept()).toBe('ready');
  expect(await has.sync()).toBe('ready');
  expect(await needs.keys()).toEqual(await has.keys());
}
async function paired() {
  const c = await newCouple();
  const [A, B] = [c.pa.start(), c.pb.start()];
  expect(await A.sync()).toBe('none');
  await join(B, A);
  return { ...c, A, B };
}
const versions = async (k: CoupleKeys) => (await k.keys()).map((x) => x.version);

describe('the couple’s key', () => {
  it('reaches both phones when they pair, and is still there after a restart', async () => {
    const { pa, A } = await paired();
    expect(await versions(A)).toEqual([1]);
    const again = pa.start();
    expect(await again.sync()).toBe('ready');
    expect(await again.keys()).toEqual(await A.keys());
  });

  it('never shows the server a key, or the recovery code', async () => {
    const { pa, A, coupleId } = await paired();
    const code = await A.newRecovery();
    const stored = JSON.stringify([
      await t.sql`SELECT * FROM couples WHERE id = ${coupleId}`,
      await t.sql`SELECT * FROM key_boxes WHERE couple_id = ${coupleId}`,
      await t.sql`SELECT * FROM users WHERE couple_id = ${coupleId}`,
    ]);
    for (const secret of [...pa.disk.keys!.keys.map((k) => k.key), pa.disk.keys!.me.secret, code, code.replace(/-/g, '')]) expect(stored).not.toContain(secret);
  });

  it('works when the one who asked says yes first', async () => {
    const { pa, pb } = await newCouple();
    const [A, B] = [pa.start(), pb.start()];
    await A.sync();
    await compare(B, A);
    expect(await B.accept()).toBe('none');
    await A.handOver();
    expect(await B.sync()).toBe('ready');
  });

  it('survives the app closing right after a new key was made', async () => {
    const { pa, A, B } = await paired();
    pa.failSave = true;
    await expect(A.newRecovery()).rejects.toThrow('app closed');
    pa.failSave = false;
    const again = pa.start();
    expect(await again.sync()).toBe('ready');
    await B.sync();
    expect(await versions(again)).toEqual([2, 1]);
    expect(await again.keys()).toEqual(await B.keys());
  });

  it('lets only one of two new keys win', async () => {
    const { A, B } = await paired();
    const results = await Promise.allSettled([A.newRecovery(), B.newRecovery()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    await Promise.all([A.sync(), B.sync()]);
    expect(await A.keys()).toEqual(await B.keys());
    expect(await A.recoveryCode()).toBe(await B.recoveryCode());
  });
});

describe('losing phones', () => {
  it('one phone: your partner lets the new one in, with everything and a new key', async () => {
    const { a, b, coupleId, A } = await paired();
    await A.newRecovery();
    const old = await A.keys();
    const B2 = phone(b, a, coupleId).start();
    expect(await B2.sync()).toBe('need_key');
    await expect(B2.newRecovery()).rejects.toThrow('need_key');
    await join(B2, A);
    expect(await versions(B2)).toEqual([3, 2, 1]);
    expect(await B2.keys()).toEqual(expect.arrayContaining(old));
    expect(await B2.recoveryCode()).toBe(await A.recoveryCode());
  });

  it('the old phone doesn’t get the new key', async () => {
    const { a, b, coupleId, pb, A } = await paired();
    await join(phone(b, a, coupleId).start(), A);
    expect(await pb.start().sync()).toBe('need_key');
    expect(pb.disk.keys!.keys.map((k) => k.version)).toEqual([1]);
  });

  it('one phone, partner away: the recovery code, and the partner’s phone follows by itself', async () => {
    const { a, b, coupleId, A } = await paired();
    const code = await A.newRecovery();
    const B2 = phone(b, a, coupleId).start();
    await expect(B2.recover('0000-0000-0000-0000-0000-0000')).rejects.toThrow('wrong_code');
    await expect(B2.recover('hello')).rejects.toThrow('wrong_code');
    await B2.recover(code.toLowerCase());
    expect(await B2.sync()).toBe('ready');
    expect(await A.sync()).toBe('ready');
    expect(await A.keys()).toEqual(await B2.keys());
    expect(await versions(A)).toEqual([3, 2, 1]);
  });

  it('both phones: one uses the code, then lets the other in', async () => {
    const { a, b, coupleId, A } = await paired();
    const code = await A.newRecovery();
    const [A2, B2] = [phone(a, b, coupleId).start(), phone(b, a, coupleId).start()];
    expect(await A2.sync()).toBe('need_key');
    expect(await B2.sync()).toBe('need_key');
    await A2.recover(code);
    expect(await A2.sync()).toBe('partner_needs_key');
    await join(B2, A2);
    expect(await versions(B2)).toEqual([4, 3, 2, 1]);
  });

  it('both phones and no code: a new start, without the old keys', async () => {
    const { a, b, coupleId } = await paired();
    const [A2, B2] = [phone(a, b, coupleId).start(), phone(b, a, coupleId).start()];
    await A2.startOver();
    expect(await versions(A2)).toEqual([2]);
    await join(B2, A2);
    expect(await versions(B2)).toEqual([3, 2]);
  });

  it('a new recovery code ends the old one', async () => {
    const { a, b, coupleId, A } = await paired();
    const old = await A.newRecovery();
    const now = await A.newRecovery();
    const B2 = phone(b, a, coupleId).start();
    await expect(B2.recover(old)).rejects.toThrow('wrong_code');
    await B2.recover(now);
  });

  it('signing in on a new phone signs the old one out', async () => {
    const { a } = await t.couple();
    const r = await t.req('POST', '/auth/login', { json: { username: a.username, password: a.password } });
    expect((await t.req('GET', '/me', { token: a.token })).status).toBe(401);
    expect((await t.req('GET', '/me', { token: r.data.token })).status).toBe(200);
  });
});

describe('a server that cheats', () => {
  it('in between while you compare: the digits differ', async () => {
    const { pa, pb } = await newCouple();
    const [A, B] = [pa.start(), pb.start()];
    await A.sync();
    const fake = newHello(aes, newKeyPair(aes));
    pb.lie = (i) => (i.handover?.answer ? { ...i, handover: { ...i.handover, answer: { open: hex(fake.open), random: hex(fake.random) } } } : i);
    const [one, two] = await compare(B, A);
    expect(one).not.toBe(two);
  });

  it('shows another key than was promised: refused', async () => {
    const { pa, pb } = await newCouple();
    const [A, B] = [pa.start(), pb.start()];
    const fake = newHello(aes, newKeyPair(aes));
    pa.lie = (i) => (i.handover?.shown ? { ...i, handover: { ...i.handover, shown: { open: hex(fake.open), random: hex(fake.random) } } } : i);
    await B.ask();
    await A.code();
    await B.code();
    await expect(A.code()).rejects.toThrow('cheating');
    await expect(A.handOver()).rejects.toThrow('not_ready');
  });

  it('hands out a key of its own: not taken', async () => {
    const { pb, B, coupleId } = await paired();
    const own = newKeyPair(aes);
    const before = await B.keys();
    const mine = pb.disk.keys!.me.open;
    const box = hex(await lockKeys(aes, [...before, newCoupleKey(aes, 2)], own, Buffer.from(mine, 'hex'), coupleId));
    pb.lie = (i) => ({ ...i, version: 2, boxes: [{ to: mine, from: hex(own.open), box }] });
    expect(await B.sync()).toBe('need_key');
    // Says it's from the partner.
    pb.lie = (i) => ({ ...i, version: 2, boxes: [{ to: mine, from: pb.disk.keys!.partner!, box }] });
    await expect(B.sync()).rejects.toThrow('cheating');
    expect(await B.keys()).toEqual(before);
  });

  it('makes a recovery box of its own, from all it knows: refused', async () => {
    const { a, b, coupleId, A } = await paired();
    const code = await A.newRecovery();
    const own = newKeyPair(aes);
    const pb2 = phone(b, a, coupleId);
    pb2.lie = (i) => {
      const real = i.boxes.find((x) => x.to !== i.partner && x.to !== x.from && x.to !== i.mine)!;
      return { ...i, boxes: i.boxes.map((x) => ({ ...x, to: x.to, from: hex(own.open), box: real.box })) };
    };
    await expect(pb2.start().recover(code)).rejects.toThrow('cheating');
  });

  it('goes back to an older key: noticed', async () => {
    const { pb, A, B } = await paired();
    const old = (await t.req('GET', '/keys', { token: (await t.couple()).a.token })).data as KeysInfo;
    await A.newRecovery();
    await B.sync();
    pb.lie = (i) => ({ ...i, version: 1, roster: old.roster });
    await expect(B.sync()).rejects.toThrow('cheating');
  });

  it('says your partner has another phone: nothing is locked for it', async () => {
    const { pa, A } = await paired();
    const own = hex(newKeyPair(aes).open);
    pa.lie = (i) => ({ ...i, partner: own });
    expect(await A.sync()).toBe('partner_needs_key');
    await A.newRecovery();
    expect(pa.disk.keys!.partner).not.toBe(own);
    const { data } = await t.req('GET', '/keys', { token: (await t.couple()).a.token });
    expect(JSON.stringify(data)).not.toContain(own);
  });
});

describe('the key routes', () => {
  it('are only for the two of you', async () => {
    const { a } = await t.couple();
    const alone = await t.signup();
    expect((await t.req('GET', '/keys')).status).toBe(401);
    expect((await t.req('GET', '/keys', { token: alone.token })).status).toBe(403);
    expect((await t.req('PUT', '/keys/phone', { token: a.token, json: { open: 'zz' } })).status).toBe(400);
  });

  it('forget the phone when you leave', async () => {
    const { a, coupleId } = await paired();
    await t.req('POST', '/pair/leave', { token: a.token });
    const [row] = await t.sql`SELECT key_open FROM users WHERE id = ${a.user.id}`;
    expect(row!.key_open).toBeNull();
    expect(await t.sql`SELECT 1 FROM key_handovers WHERE couple_id = ${coupleId}`).toHaveLength(0);
  });
});
