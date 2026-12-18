import { createHash, randomBytes, randomInt } from 'node:crypto';
import argon2 from 'argon2';
import { PAIR_CODE_ALPHABET, PAIR_CODE_LENGTH } from '@lockheart/shared';

/** argon2id with library defaults (m=64MiB, t=3, p=4). */
export const hashPassword = (password: string) => argon2.hash(password, { type: argon2.argon2id });

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

/** Precomputed hash used to keep login timing similar for unknown emails. */
let dummyHash: Promise<string> | null = null;
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hashPassword('lockheart-dummy-password');
  await verifyPassword(await dummyHash, password);
}

/** Long random session token (256 bits). Only its SHA-256 is stored. */
export const newSessionToken = () => randomBytes(32).toString('base64url');
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export const newResetCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

export function newPairCode(): string {
  let out = '';
  for (let i = 0; i < PAIR_CODE_LENGTH; i++) out += PAIR_CODE_ALPHABET[randomInt(0, PAIR_CODE_ALPHABET.length)];
  return out;
}
