import { webcrypto } from 'node:crypto';
import type { Aes } from '../../mobile/src/lib/crypt/aes';

// The app's encryption, with Node's AES in place of the phone's.
const keyFor = (key: Uint8Array, use: 'encrypt' | 'decrypt') => webcrypto.subtle.importKey('raw', Buffer.from(key), 'AES-GCM', false, [use]);
export const aes: Aes = {
  random: (n) => webcrypto.getRandomValues(new Uint8Array(n)),
  seal: async (key, data, bound) => {
    const iv = Buffer.from(aes.random(12));
    const out = await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: Buffer.from(bound) }, await keyFor(key, 'encrypt'), Buffer.from(data));
    return new Uint8Array(Buffer.concat([iv, Buffer.from(out)]));
  },
  open: async (key, sealed, bound) =>
    new Uint8Array(
      await webcrypto.subtle.decrypt(
        { name: 'AES-GCM', iv: Buffer.from(sealed.slice(0, 12)), additionalData: Buffer.from(bound) },
        await keyFor(key, 'decrypt'),
        Buffer.from(sealed.slice(12)),
      ),
    ),
};
