import { Readable } from 'node:stream';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import sharp from 'sharp';
import { MAX_PHOTO_BYTES, MAX_VOICE_BYTES, sealedPhotoSchema } from '@lockheart/shared';
import type { Deps, HonoEnv } from './context';
import { ApiError } from './http';

const MAX_SIDE = 1600;
const THUMB_SIDE = 480;

export const isUuid = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

export const photoBodyLimit = bodyLimit({
  maxSize: MAX_PHOTO_BYTES + 64 * 1024, // multipart overhead
  onError: () => {
    throw new ApiError(413, 'too_large');
  },
});

export const voiceBodyLimit = bodyLimit({
  maxSize: MAX_VOICE_BYTES + 64 * 1024,
  onError: () => {
    throw new ApiError(413, 'too_large');
  },
});

/** Reads a multipart body: its text fields plus the `image` file, if any. (A voice message comes under that name too.) */
export async function readPhotoForm(c: Context): Promise<{ fields: Record<string, unknown>; image: Buffer | null }> {
  let form: Record<string, string | File | (string | File)[]>;
  try {
    form = await c.req.parseBody();
  } catch {
    throw new ApiError(400, 'invalid_multipart');
  }
  const { image, ...fields } = form;
  if (image == null) return { fields, image: null };
  if (!(image instanceof File)) throw new ApiError(400, 'missing_image');
  if (image.size > MAX_PHOTO_BYTES) throw new ApiError(413, 'too_large');
  return { fields, image: Buffer.from(await image.arrayBuffer()) };
}

/** Locked files start with this byte; no picture or recording does. */
export const isSealedFile = (file: Buffer) => file[0] === 1 && file.length > 33;

/** A picture the phones locked: the small version in front, then the real one. All we can do is keep both. */
export async function storeSealedPhoto(deps: Deps, path: string, file: Buffer, fields: Record<string, unknown>) {
  const meta = sealedPhotoSchema.safeParse(fields);
  if (!meta.success) throw new ApiError(400, 'validation_failed', meta.error.issues);
  const { width, height, thumb } = meta.data;
  const [small, full] = [file.subarray(0, thumb), file.subarray(thumb)];
  if (!isSealedFile(small) || !isSealedFile(full)) throw new ApiError(415, 'invalid_image');
  const storage_key = await deps.storage.put(`${path}.sealed`, full, 'application/octet-stream');
  const thumb_key = await deps.storage.put(`${path}_thumb.sealed`, small, 'application/octet-stream');
  return { storage_key, thumb_key, width, height };
}

/** Locked or not, whatever this couple sends. Plain ones only until they're encrypted. */
export async function storeAnyPhoto(deps: Deps, path: string, file: Buffer, fields: Record<string, unknown>, sealed: boolean) {
  if (isSealedFile(file)) return storeSealedPhoto(deps, path, file, fields);
  if (sealed) throw new ApiError(409, 'must_be_sealed');
  return storePhoto(deps, path, file);
}

/**
 * Stores a photo plus a small version of it. Both are re-encoded, which applies the camera's
 * rotation and drops everything else in the file, such as where it was taken.
 */
export async function storePhoto(deps: Deps, path: string, image: Buffer) {
  let full: { data: Buffer; info: { width: number; height: number } };
  let thumb: Buffer;
  try {
    const { format } = await sharp(image).metadata();
    if (!format || !['jpeg', 'png', 'webp'].includes(format)) throw new Error('unsupported format');
    full = await sharp(image, { limitInputPixels: 50_000_000 })
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    thumb = await sharp(full.data)
      .resize({ width: THUMB_SIDE, height: THUMB_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 76 })
      .toBuffer();
  } catch {
    throw new ApiError(415, 'invalid_image');
  }
  const storage_key = await deps.storage.put(`${path}.webp`, full.data, 'image/webp');
  const thumb_key = await deps.storage.put(`${path}_thumb.webp`, thumb, 'image/webp');
  return { storage_key, thumb_key, width: full.info.width, height: full.info.height };
}

export async function streamObject(deps: Deps, c: Context<HonoEnv>, key: string | null) {
  const obj = key ? await deps.storage.get(key) : null;
  if (!obj) throw new ApiError(404, 'not_found');
  c.header('Content-Type', obj.contentType);
  if (obj.size != null) c.header('Content-Length', String(obj.size));
  // The image behind an id never changes; let the phone cache it privately.
  c.header('Cache-Control', 'private, max-age=31536000, immutable');
  return c.body(Readable.toWeb(obj.stream) as ReadableStream);
}
