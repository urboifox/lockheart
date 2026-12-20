import { ImageFormat, Skia, type SkImage } from '@shopify/react-native-skia';
import { File, Paths } from 'expo-file-system';
import { API_URL } from './config';
import { getToken } from './session';
import { uuid } from './uuid';

const MAX_SIDE = 1600;

export type ReadyPhoto = { uri: string; width: number; height: number };

/** Keeps an image as a JPEG file in the cache. */
export function saveJpeg(image: SkImage): ReadyPhoto {
  const file = new File(Paths.cache, `photo-${uuid()}.jpg`);
  file.create({ overwrite: true });
  file.write(image.encodeToBytes(ImageFormat.JPEG, 86));
  return { uri: file.uri, width: image.width(), height: image.height() };
}

/** Shrinks a picked photo to a JPEG of at most 1600 px, so it uploads fast on mobile data. */
export async function preparePhoto(uri: string): Promise<ReadyPhoto> {
  const img = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(uri));
  if (!img) throw new Error('Couldn’t open that photo.');
  const k = Math.min(1, MAX_SIDE / Math.max(img.width(), img.height()));
  const width = Math.max(1, Math.round(img.width() * k));
  const height = Math.max(1, Math.round(img.height() * k));
  const surface = Skia.Surface.Make(width, height);
  if (!surface) throw new Error('Couldn’t open that photo.');
  const canvas = surface.getCanvas();
  canvas.drawColor(Skia.Color('#FFFFFF'));
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  canvas.drawImageRect(img, Skia.XYWHRect(0, 0, img.width(), img.height()), Skia.XYWHRect(0, 0, width, height), paint);
  surface.flush();
  return saveJpeg(surface.makeImageSnapshot());
}

/** A photo from the chat, ready to be uploaded somewhere else. */
export async function downloadMessagePhoto(messageId: string): Promise<ReadyPhoto> {
  const file = await File.downloadFileAsync(`${API_URL}/messages/${messageId}/image`, new File(Paths.cache, `message-${messageId}.webp`), {
    headers: { Authorization: `Bearer ${(await getToken()) ?? ''}` },
    idempotent: true,
  });
  try {
    return await preparePhoto(file.uri);
  } finally {
    file.delete();
  }
}
