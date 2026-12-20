import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync, getRandomBytes } from 'expo-crypto';
import type { Aes } from './aes';

/** Keys already handed to the native side, by the array they came in. */
const native = new WeakMap<Uint8Array, ReturnType<typeof AESEncryptionKey.import>>();
const keyOf = (key: Uint8Array) => {
  let k = native.get(key);
  if (!k) native.set(key, (k = AESEncryptionKey.import(key)));
  return k;
};

/** Android's own AES, which uses the processor's encryption instructions. */
export const phoneAes: Aes = {
  seal: async (key, data, additionalData) => (await aesEncryptAsync(data, await keyOf(key), { additionalData })).combined(),
  open: async (key, sealed, additionalData) =>
    (await aesDecryptAsync(AESSealedData.fromCombined(sealed), await keyOf(key), { additionalData })) as Uint8Array,
  random: (count) => getRandomBytes(count),
};
