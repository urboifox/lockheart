/**
 * AES-256-GCM as the rest of the encryption sees it. On the phone it's native (aes-phone.ts), in the tests it's Node's.
 * A sealed piece is always nonce (12 bytes, fresh every time), scrambled data, tag (16 bytes).
 */
export type Aes = {
  seal: (key: Uint8Array, data: Uint8Array, bound: Uint8Array) => Promise<Uint8Array>;
  /** Throws when the key is wrong, or anything was changed. */
  open: (key: Uint8Array, sealed: Uint8Array, bound: Uint8Array) => Promise<Uint8Array>;
  random: (count: number) => Uint8Array;
};
