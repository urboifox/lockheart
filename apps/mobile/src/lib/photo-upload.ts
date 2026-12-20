import { Skia } from '@shopify/react-native-skia';
import { fetchPicture, fitted, saveWebp, type ReadyPicture } from './pictures';

const MAX_SIDE = 1600;

export type ReadyPhoto = ReadyPicture;

/** Shrinks a picked photo to at most 1600 px, so it uploads fast on mobile data. Drawn anew, so where it was taken isn't in it anymore. */
export async function preparePhoto(uri: string): Promise<ReadyPhoto> {
  const img = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(uri));
  if (!img) throw new Error('Couldn’t open that photo.');
  return saveWebp(fitted(img, MAX_SIDE));
}

/** A photo from the chat, ready to be uploaded somewhere else. */
export const downloadMessagePhoto = async (messageId: string): Promise<ReadyPhoto> =>
  preparePhoto(await fetchPicture({ of: 'messages', id: messageId, size: 'image' }));
