import { ClipOp, ImageFormat, Skia, type SkImage } from '@shopify/react-native-skia';
import { Directory, File, Paths } from 'expo-file-system';
import { API_URL } from './config';
import { isEncrypted, lockBytes, openFileBytes, OURS, type Item } from './crypt/vault';
import { getToken } from './session';
import { uuid } from './uuid';

/**
 * Every picture of the two of you, kept on the phone as a file once it's been opened. They come from the server locked
 * (or readable, from before encryption), and only this phone's own storage has them as pictures.
 */
export type PictureOf = 'messages' | 'drawings' | 'moments';
export type Size = 'image' | 'thumb';
/** `version`: changes when a card gets another photo. */
export type Picture = { of: PictureOf; id: string; size: Size; version?: string };

const KIND = { messages: 'photo', drawings: 'drawing', moments: 'card' };
const itemOf = ({ of, id, size }: Pick<Picture, 'of' | 'id' | 'size'>): Item => ({
  kind: KIND[of] + (size === 'thumb' ? '-small' : ''),
  id,
  // A card belongs to you both.
  ...(of === 'moments' ? { mine: OURS } : {}),
});

const folder = () => new Directory(Paths.cache, 'pictures');
const fileOf = ({ of, id, size, version }: Picture) => new File(folder(), `${of}-${id}-${size}${version ? `-${version}` : ''}.webp`);
const onTheWay = new Map<string, Promise<string>>();

function ready() {
  const dir = folder();
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
}

export function pictureOnPhone(p: Picture): string | null {
  const file = fileOf(p);
  // Empty: the phone went off before it was written down. Then it's loaded again.
  return file.exists && file.size > 0 ? file.uri : null;
}

async function keep(p: Picture, bytes: Uint8Array): Promise<string> {
  ready();
  // Under another name until it's complete, so half a picture is never shown.
  const part = new File(folder(), `${uuid()}.part`);
  part.create({ overwrite: true });
  await part.write(bytes);
  const file = fileOf(p);
  await part.move(file, { overwrite: true });
  return file.uri;
}

/** The file as the server has it. */
export async function download(path: string): Promise<Uint8Array> {
  const part = new File(Paths.cache, `${uuid()}.part`);
  try {
    await File.downloadFileAsync(API_URL + path, part, {
      headers: { Authorization: `Bearer ${(await getToken()) ?? ''}` },
      idempotent: true,
    });
    return await part.bytes();
  } finally {
    if (part.exists) part.delete();
  }
}

/** Fetches and opens it once, however many ask for it. */
export function fetchPicture(p: Picture): Promise<string> {
  const here = pictureOnPhone(p);
  if (here) return Promise.resolve(here);
  const name = fileOf(p).uri;
  const coming = onTheWay.get(name);
  if (coming) return coming;
  const load = (async () => {
    const bytes = await download(`/${p.of}/${p.id}/${p.size}${p.version ? `?v=${p.version}` : ''}`);
    return keep(p, await openFileBytes(itemOf(p), bytes));
  })().finally(() => onTheWay.delete(name));
  onTheWay.set(name, load);
  return load;
}

/** Signing out or leaving each other: forget them. */
export function clearPictures() {
  try {
    const dir = folder();
    if (dir.exists) dir.delete();
  } catch {
    // Nothing there.
  }
}

// ---------- Making them ----------

const THUMB = 480;
const THUMB_QUALITY = 76;
export const PHOTO_QUALITY = 82;
/** Drawings have thin lines and end up on the lock screen. */
export const DRAWING_QUALITY = 90;

/** The image in another size. `crisp`: shrinking in halves, so a big photo doesn't get jagged. */
export function resized(img: SkImage, width: number, height: number): SkImage {
  let from = img;
  // A single step samples only a few pixels around each spot; more than half at once would skip some.
  for (;;) {
    const w = Math.max(width, Math.ceil(from.width() / 2));
    const h = Math.max(height, Math.ceil(from.height() / 2));
    const surface = Skia.Surface.Make(w, h);
    if (!surface) throw new Error('Couldn’t open that photo.');
    const canvas = surface.getCanvas();
    canvas.clipRect(Skia.XYWHRect(0, 0, w, h), ClipOp.Intersect, false);
    canvas.drawColor(Skia.Color('#FFFFFF'));
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    canvas.drawImageRect(from, Skia.XYWHRect(0, 0, from.width(), from.height()), Skia.XYWHRect(0, 0, w, h), paint);
    surface.flush();
    from = surface.makeImageSnapshot();
    if (w === width && h === height) return from;
  }
}

/** Fits it into a square of `max`. Never bigger than it was. */
export function fitted(img: SkImage, max: number): SkImage {
  const k = Math.min(1, max / Math.max(img.width(), img.height()));
  return resized(img, Math.max(1, Math.round(img.width() * k)), Math.max(1, Math.round(img.height() * k)));
}

export type ReadyPicture = { uri: string; width: number; height: number };

/** A WebP file in the cache: about a third of the JPEG or PNG that looks the same. */
export async function saveWebp(image: SkImage, quality = PHOTO_QUALITY): Promise<ReadyPicture> {
  const file = new File(Paths.cache, `photo-${uuid()}.webp`);
  file.create({ overwrite: true });
  await file.write(image.encodeToBytes(ImageFormat.WEBP, quality));
  return { uri: file.uri, width: image.width(), height: image.height() };
}

/** The small version, as WebP. */
export function smallOf(picture: Uint8Array, of: PictureOf): Uint8Array {
  const img = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(picture));
  if (!img) throw new Error('Couldn’t open that photo.');
  // The history and the widget show drawings by their width.
  const k = Math.min(1, THUMB / (of === 'drawings' ? img.width() : Math.max(img.width(), img.height())));
  const small = resized(img, Math.max(1, Math.round(img.width() * k)), Math.max(1, Math.round(img.height() * k)));
  return small.encodeToBytes(ImageFormat.WEBP, THUMB_QUALITY);
}

/** Both sizes locked, the small one in front. The server takes them apart again. */
export async function lockPicture(of: PictureOf, id: string, picture: Uint8Array) {
  const small = smallOf(picture, of);
  const locked = [await lockBytes(mineOf(of, id, 'thumb'), small), await lockBytes(mineOf(of, id, 'image'), picture)] as const;
  const bytes = new Uint8Array(locked[0].length + locked[1].length);
  bytes.set(locked[0]);
  bytes.set(locked[1], locked[0].length);
  return { bytes, thumb: locked[0].length };
}
const mineOf = (of: PictureOf, id: string, size: Size): Item => ({ mine: true, ...itemOf({ of, id, size }) });

/** What to upload for a picture that's ready: itself, or both sizes locked. `done` cleans up. */
export async function packPicture(
  of: PictureOf,
  id: string,
  pic: ReadyPicture,
): Promise<{ file: File; fields: Record<string, string>; done: () => void }> {
  const file = new File(pic.uri);
  if (!(await isEncrypted())) return { file, fields: {}, done: () => {} };
  const { bytes, thumb } = await lockPicture(of, id, await file.bytes());
  const sealed = new File(Paths.cache, `${uuid()}.sealed`);
  sealed.create({ overwrite: true });
  await sealed.write(bytes);
  return {
    file: sealed,
    fields: { width: String(pic.width), height: String(pic.height), thumb: String(thumb) },
    done: () => {
      if (sealed.exists) sealed.delete();
    },
  };
}

/** Your own picture, kept under its name instead of being downloaded again. */
export async function keepPicture(p: Picture, uri: string) {
  if (!pictureOnPhone(p)) await keep(p, await new File(uri).bytes());
}
