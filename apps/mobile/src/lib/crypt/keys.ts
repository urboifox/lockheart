import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import type { Aes } from './aes';
import { packed } from './bytes';

/**
 * How the couple's key gets from one phone to the other, or to a recovery code, through a server that mustn't see it.
 * See ENCRYPTION.md. Only standard parts: X25519, HKDF-SHA256 and AES-256-GCM.
 */
export type KeyPair = { secret: Uint8Array; open: Uint8Array };
/** One version of the couple's key. A new one is made when a phone is gone; old items still need the old ones. */
export type CoupleKey = { version: number; key: Uint8Array };

const LABEL = 'lockheart/1/';
const derive = (secret: Uint8Array, about: Uint8Array, size = 32) => hkdf(sha256, secret, undefined, about, size);

const pairOf = (secret: Uint8Array): KeyPair => ({ secret, open: x25519.getPublicKey(secret) });
export const newKeyPair = (aes: Aes): KeyPair => pairOf(aes.random(32));
export const newCoupleKey = (aes: Aes, version: number): CoupleKey => ({ version, key: aes.random(32) });

/**
 * Locks the couple's keys for one receiver. Mixed from a throwaway key and the sender's own, so the receiver also knows who
 * locked it: the server can't slip in a key of its own.
 */
export async function lockKeys(aes: Aes, keys: CoupleKey[], from: KeyPair, to: Uint8Array, coupleId: string): Promise<Uint8Array> {
  const once = newKeyPair(aes);
  const about = packed(LABEL + 'box', coupleId, once.open, from.open, to);
  const secret = concatBytes(x25519.getSharedSecret(once.secret, to), x25519.getSharedSecret(from.secret, to));
  const data = concatBytes(
    ...keys.map(({ version, key }) => {
      const number = new Uint8Array(4);
      new DataView(number.buffer).setUint32(0, version);
      return concatBytes(number, key);
    }),
  );
  return concatBytes(once.open, await aes.seal(derive(secret, about), data, about));
}

/** Throws unless it was locked by `from`, for this receiver and this couple. */
export async function openKeys(aes: Aes, box: Uint8Array, me: KeyPair, from: Uint8Array, coupleId: string): Promise<CoupleKey[]> {
  const once = box.slice(0, 32);
  const about = packed(LABEL + 'box', coupleId, once, from, me.open);
  const secret = concatBytes(x25519.getSharedSecret(me.secret, once), x25519.getSharedSecret(me.secret, from));
  const data = await aes.open(derive(secret, about), box.slice(32), about);
  if (!data.length || data.length % 36) throw new Error('broken key box');
  return Array.from({ length: data.length / 36 }, (_, i) => ({
    version: new DataView(data.buffer, data.byteOffset + i * 36, 4).getUint32(0),
    key: data.slice(i * 36 + 4, i * 36 + 36),
  }));
}

/**
 * The safety code. The phone that starts first only shows a fingerprint of its key and a random number (`promiseOf`), then
 * gets the other phone's, and only then shows its own. So nobody in between can try keys until the six digits match.
 */
export type Hello = { open: Uint8Array; random: Uint8Array };
export const newHello = (aes: Aes, me: KeyPair): Hello => ({ open: me.open, random: aes.random(32) });
export const promiseOf = (hello: Hello, coupleId: string) => sha256(packed(LABEL + 'promise', coupleId, hello.open, hello.random));
export const keepsPromise = (promise: Uint8Array, hello: Hello, coupleId: string) =>
  promise.length === 32 && promiseOf(hello, coupleId).every((b, i) => b === promise[i]);

/** Six digits, the same on both phones only if both saw the same two keys. */
export function safetyCode(first: Hello, second: Hello, coupleId: string): string {
  const bytes = derive(concatBytes(first.random, second.random), packed(LABEL + 'code', coupleId, first.open, second.open), 8);
  return (new DataView(bytes.buffer, bytes.byteOffset).getBigUint64(0) % 1_000_000n).toString().padStart(6, '0');
}

/** No I, L, O or U: they look like others, or spell things. */
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** 24 letters of 5 bits each: 120 random bits, far too many to guess. */
export const newRecoveryCode = (aes: Aes) =>
  Array.from(aes.random(24), (b) => LETTERS[b & 31]!)
    .join('')
    .replace(/(.{4})(?=.)/g, '$1-');

/** What someone typed, however they typed it, or null if it can't be a code. */
export function readRecoveryCode(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
  return code.length === 24 && [...code].every((ch) => LETTERS.includes(ch)) ? code : null;
}

/** The code as a key pair. Phones lock every new key for its open half, without knowing the code anymore. */
export function recoveryPair(code: string, coupleId: string): KeyPair {
  const clean = readRecoveryCode(code);
  if (!clean) throw new Error('not a recovery code');
  return pairOf(derive(utf8ToBytes(clean), packed(LABEL + 'recovery', coupleId)));
}
