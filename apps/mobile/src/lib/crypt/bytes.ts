import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';

/**
 * Joins pieces so that no two different lists give the same bytes: each one has its length in front.
 * Everything that's bound to a key or an item goes through here.
 */
export function packed(...parts: (string | number | Uint8Array)[]): Uint8Array {
  return concatBytes(
    ...parts.flatMap((part) => {
      const bytes = part instanceof Uint8Array ? part : utf8ToBytes(String(part));
      const size = new Uint8Array(4);
      new DataView(size.buffer).setUint32(0, bytes.length);
      return [size, bytes];
    }),
  );
}
