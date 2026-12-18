import type { Env } from '../env';
import { ImageKitStorage } from './imagekit';
import { LocalStorage } from './local';
import type { Storage, StoredObject } from './types';

export type { Storage, StoredObject } from './types';

/**
 * New images go to the configured driver (STORAGE_DRIVER). Reads and deletes are routed by the
 * stored key's format ("ik:..." = ImageKit, anything else = local disk), so switching drivers
 * never orphans images that were stored before the switch.
 */
class RoutedStorage implements Storage {
  constructor(
    private readonly primary: Storage,
    private readonly local: LocalStorage,
    private readonly imagekit: ImageKitStorage | null,
  ) {}

  get driver() {
    return this.primary.driver;
  }

  private forKey(key: string): Storage {
    if (key.startsWith('ik:')) {
      if (!this.imagekit) throw new Error('Image is stored in ImageKit but ImageKit is not configured');
      return this.imagekit;
    }
    return this.local;
  }

  put(key: string, data: Buffer, contentType: string): Promise<string> {
    return this.primary.put(key, data, contentType);
  }
  get(key: string): Promise<StoredObject | null> {
    return this.forKey(key).get(key);
  }
  delete(key: string): Promise<void> {
    return this.forKey(key).delete(key);
  }
}

function imageKitFromEnv(env: Env): ImageKitStorage | null {
  const { IMAGEKIT_URL, IMAGEKIT_PUBLIC_KEY, IMAGEKIT_PRIVATE_KEY } = env;
  if (!IMAGEKIT_URL || !IMAGEKIT_PUBLIC_KEY || !IMAGEKIT_PRIVATE_KEY) return null;
  return new ImageKitStorage({
    urlEndpoint: IMAGEKIT_URL,
    uploadUrl: env.IMAGEKIT_UPLOAD_URL ?? 'https://upload.imagekit.io',
    apiUrl: env.IMAGEKIT_API_URL ?? 'https://api.imagekit.io',
    publicKey: IMAGEKIT_PUBLIC_KEY,
    privateKey: IMAGEKIT_PRIVATE_KEY,
    folder: env.IMAGEKIT_FOLDER,
  });
}

export function createStorage(env: Env): Storage {
  const local = new LocalStorage(env.STORAGE_LOCAL_DIR);
  const imagekit = imageKitFromEnv(env);
  if (env.STORAGE_DRIVER === 'imagekit' && !imagekit) {
    throw new Error('STORAGE_DRIVER=imagekit needs IMAGEKIT_URL, IMAGEKIT_PUBLIC_KEY and IMAGEKIT_PRIVATE_KEY');
  }
  const primary = env.STORAGE_DRIVER === 'imagekit' ? imagekit! : local;
  return new RoutedStorage(primary, local, imagekit);
}
