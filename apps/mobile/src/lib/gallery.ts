import { File, Paths } from 'expo-file-system';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import { API_URL } from './config';
import { getToken } from './session';

/** Downloads a drawing's full PNG and saves it to the phone's gallery. */
export async function saveDrawingToGallery(drawingId: string): Promise<void> {
  const perm = await requestPermissionsAsync(true, ['photo']);
  if (!perm.granted) throw new Error('Allow Lockheart to save photos in Settings.');
  const token = await getToken();
  const dest = new File(Paths.cache, `lockheart-${drawingId}.png`);
  try {
    const file = await File.downloadFileAsync(`${API_URL}/drawings/${drawingId}/image`, dest, {
      headers: { Authorization: `Bearer ${token ?? ''}` },
      idempotent: true,
    });
    await Asset.create(file.uri);
  } finally {
    try {
      if (dest.exists) dest.delete();
    } catch {}
  }
}
