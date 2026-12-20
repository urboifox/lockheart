import { concatBytes } from '@noble/hashes/utils.js';
import type { Aes } from './aes';
import { packed } from './bytes';
import type { CoupleKey } from './keys';

/** What an item is. Bound to it, so the server can't hand it out as another one, in another place or from someone else. */
export type About = { coupleId: string; kind: string; id: string; by: string };

/** First byte of everything sealed; then the key's version (4 bytes), then nonce, data and tag. */
const FORMAT = 1;
const HEAD = 5;

export class CannotOpen extends Error {
  why: 'unknown_key' | 'changed' | 'format';
  constructor(why: 'unknown_key' | 'changed' | 'format') {
    super(`cannot open: ${why}`);
    this.why = why;
  }
}

const boundTo = (a: About, head: Uint8Array) => packed('lockheart/1/item', head, a.coupleId, a.kind, a.id, a.by);

export async function seal(aes: Aes, { version, key }: CoupleKey, data: Uint8Array, about: About): Promise<Uint8Array> {
  const head = new Uint8Array(HEAD);
  head[0] = FORMAT;
  new DataView(head.buffer).setUint32(1, version);
  return concatBytes(head, await aes.seal(key, data, boundTo(about, head)));
}

export async function unseal(aes: Aes, keys: CoupleKey[], sealed: Uint8Array, about: About): Promise<Uint8Array> {
  if (sealed.length < HEAD + 28 || sealed[0] !== FORMAT) throw new CannotOpen('format');
  const head = sealed.slice(0, HEAD);
  const version = new DataView(head.buffer).getUint32(1);
  const key = keys.find((k) => k.version === version);
  if (!key) throw new CannotOpen('unknown_key');
  try {
    return await aes.open(key.key, sealed.slice(HEAD), boundTo(about, head));
  } catch {
    throw new CannotOpen('changed');
  }
}
