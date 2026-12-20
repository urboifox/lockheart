import { describe, expect, it } from 'vitest';
import { packed } from '../../mobile/src/lib/crypt/bytes';
import {
  keepsPromise,
  lockKeys,
  newCoupleKey,
  newHello,
  newKeyPair,
  newRecoveryCode,
  openKeys,
  promiseOf,
  readRecoveryCode,
  recoveryPair,
  safetyCode,
} from '../../mobile/src/lib/crypt/keys';
import { CannotOpen, seal, unseal } from '../../mobile/src/lib/crypt/seal';
import { aes } from './node-aes';

const COUPLE = 'couple-1';
const text = (s: string) => new Uint8Array(Buffer.from(s));
const about = { coupleId: COUPLE, kind: 'message', id: 'm1', by: 'u1' };

describe('items', () => {
  const key = newCoupleKey(aes, 7);

  it('come back as they were, and look different every time', async () => {
    for (const s of ['', 'واحشني ♡', 'x'.repeat(5000)]) {
      const a = await seal(aes, key, text(s), about);
      const b = await seal(aes, key, text(s), about);
      expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
      if (s) expect(Buffer.from(a).includes(Buffer.from(s))).toBe(false);
      expect(Buffer.from(await unseal(aes, [key], a, about)).toString()).toBe(s);
    }
  });

  it('can’t be changed anywhere, cut or made longer', async () => {
    const a = await seal(aes, key, text('hello'), about);
    for (let i = 0; i < a.length; i++) {
      const bad = a.slice();
      bad[i]! ^= 1;
      await expect(unseal(aes, [key], bad, about), `byte ${i}`).rejects.toThrow(CannotOpen);
    }
    await expect(unseal(aes, [key], a.slice(0, -1), about)).rejects.toThrow(CannotOpen);
    await expect(unseal(aes, [key], new Uint8Array([...a, 1]), about)).rejects.toThrow(CannotOpen);
    await expect(unseal(aes, [key], new Uint8Array(0), about)).rejects.toThrow(CannotOpen);
  });

  it('can’t be handed out as another one', async () => {
    const a = await seal(aes, key, text('hello'), about);
    for (const other of [{ id: 'm2' }, { by: 'u2' }, { kind: 'todo' }, { coupleId: 'couple-2' }])
      await expect(unseal(aes, [key], a, { ...about, ...other })).rejects.toThrow('changed');
    await expect(unseal(aes, [newCoupleKey(aes, 7)], a, about)).rejects.toThrow('changed');
    await expect(unseal(aes, [newCoupleKey(aes, 8)], a, about)).rejects.toThrow('unknown_key');
  });

  it('never mixes up two lists of parts', () => {
    expect(packed('ab', 'c')).not.toEqual(packed('a', 'bc'));
    expect(packed('a', '')).not.toEqual(packed('a'));
  });
});

describe('handing over the key', () => {
  const [one, two, server] = [newKeyPair(aes), newKeyPair(aes), newKeyPair(aes)];
  const keys = [newCoupleKey(aes, 1), newCoupleKey(aes, 2)];

  it('gives the other phone every version', async () => {
    const box = await lockKeys(aes, keys, one, two.open, COUPLE);
    expect(await openKeys(aes, box, two, one.open, COUPLE)).toEqual(keys);
  });

  it('only opens for that phone, from that phone, for that couple', async () => {
    const box = await lockKeys(aes, keys, one, two.open, COUPLE);
    await expect(openKeys(aes, box, server, one.open, COUPLE)).rejects.toThrow();
    await expect(openKeys(aes, box, two, server.open, COUPLE)).rejects.toThrow();
    await expect(openKeys(aes, box, two, one.open, 'couple-2')).rejects.toThrow();
    // The server knows both open halves, and makes a box with a key it picked itself.
    const fake = await lockKeys(aes, [newCoupleKey(aes, 1)], server, two.open, COUPLE);
    await expect(openKeys(aes, fake, two, one.open, COUPLE)).rejects.toThrow();
  });

  it('refuses keys that would make the secret known', async () => {
    await expect(lockKeys(aes, keys, one, new Uint8Array(32), COUPLE)).rejects.toThrow();
  });

  it('shows the same six digits on both phones, and others when someone is in between', () => {
    const [a, b] = [newHello(aes, one), newHello(aes, two)];
    expect(safetyCode(a, b, COUPLE)).toMatch(/^\d{6}$/);
    expect(safetyCode(a, b, COUPLE)).toBe(safetyCode({ ...a }, { ...b }, COUPLE));
    expect(keepsPromise(promiseOf(a, COUPLE), a, COUPLE)).toBe(true);
    expect(keepsPromise(promiseOf(a, COUPLE), { ...a, open: server.open }, COUPLE)).toBe(false);
    expect(keepsPromise(new Uint8Array(0), a, COUPLE)).toBe(false);
    // In between, the server has to show each phone a key of its own. A match is one in a million each time.
    let same = 0;
    for (let i = 0; i < 300; i++) same += +(safetyCode(a, newHello(aes, server), COUPLE) === safetyCode(newHello(aes, server), b, COUPLE));
    expect(same).toBeLessThanOrEqual(1);
  });
});

describe('the recovery code', () => {
  it('opens what was locked for it, however it’s typed', async () => {
    const phone = newKeyPair(aes);
    const keys = [newCoupleKey(aes, 1)];
    const code = newRecoveryCode(aes);
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){5}[0-9A-HJKMNP-TV-Z]{4}$/);
    const box = await lockKeys(aes, keys, phone, recoveryPair(code, COUPLE).open, COUPLE);
    const typed = ` ${code.toLowerCase().replace(/-/g, ' ').replace(/1/g, 'l').replace(/0/g, 'o')} `;
    expect(await openKeys(aes, box, recoveryPair(typed, COUPLE), phone.open, COUPLE)).toEqual(keys);
    await expect(openKeys(aes, box, recoveryPair(newRecoveryCode(aes), COUPLE), phone.open, COUPLE)).rejects.toThrow();
    await expect(openKeys(aes, box, recoveryPair(code, 'couple-2'), phone.open, COUPLE)).rejects.toThrow();
  });

  it('knows what can’t be one', () => {
    for (const bad of ['', 'ABCD', 'U'.repeat(24), 'A'.repeat(25)]) expect(readRecoveryCode(bad)).toBeNull();
  });
});
