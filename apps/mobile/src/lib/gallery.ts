import { ImageFormat, Skia } from '@shopify/react-native-skia';
import { File, Paths } from 'expo-file-system';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import { fetchPicture } from './pictures';

/** Saves a drawing to the phone's gallery. As a JPEG: every other app opens those. */
export async function saveDrawingToGallery(drawingId: string): Promise<void> {
  const perm = await requestPermissionsAsync(true, ['photo']);
  if (!perm.granted) throw new Error('Allow Lockheart to save photos in Settings.');
  const image = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(await fetchPicture({ of: 'drawings', id: drawingId, size: 'image' })));
  if (!image) throw new Error('Couldn’t open that drawing.');
  const file = new File(Paths.cache, `lockheart-${drawingId}.jpg`);
  try {
    file.create({ overwrite: true });
    await file.write(image.encodeToBytes(ImageFormat.JPEG, 95));
    await Asset.create(file.uri);
  } finally {
    if (file.exists) file.delete();
  }
}
