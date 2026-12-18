import type { Env } from '../env';
import { ImageKitStorage } from './imagekit';
import { LocalStorage } from './local';
import type { Storage } from './types';

export type { Storage, StoredObject } from './types';

export function createStorage(env: Env): Storage {
  if (env.STORAGE_DRIVER === 'imagekit') {
    const { IMAGEKIT_URL, IMAGEKIT_PUBLIC_KEY, IMAGEKIT_PRIVATE_KEY } = env;
    if (!IMAGEKIT_URL || !IMAGEKIT_PUBLIC_KEY || !IMAGEKIT_PRIVATE_KEY) {
      throw new Error('STORAGE_DRIVER=imagekit needs IMAGEKIT_URL, IMAGEKIT_PUBLIC_KEY and IMAGEKIT_PRIVATE_KEY');
    }
    return new ImageKitStorage({
      urlEndpoint: IMAGEKIT_URL,
      uploadUrl: env.IMAGEKIT_UPLOAD_URL ?? 'https://upload.imagekit.io',
      apiUrl: env.IMAGEKIT_API_URL ?? 'https://api.imagekit.io',
      publicKey: IMAGEKIT_PUBLIC_KEY,
      privateKey: IMAGEKIT_PRIVATE_KEY,
      folder: env.IMAGEKIT_FOLDER,
    });
  }
  return new LocalStorage(env.STORAGE_LOCAL_DIR);
}
