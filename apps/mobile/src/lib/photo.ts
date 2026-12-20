import * as ImagePicker from 'expo-image-picker';
import { toast } from './toast';

/** Android's own photo sheet, for several at once. Needs no permission. Empty if cancelled. */
export async function pickPhotos(limit: number): Promise<string[]> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.9,
    allowsMultipleSelection: limit > 1,
    selectionLimit: limit,
    orderedSelection: true,
  });
  return result.canceled ? [] : result.assets.slice(0, limit).map((a) => a.uri);
}

/** Picks a photo from the gallery or camera. Returns a local file uri, or null if cancelled. */
export async function pickPhoto(source: 'library' | 'camera'): Promise<string | null> {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      toast('Allow camera access in Settings to take a photo', true);
      return null;
    }
  }
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    // < 1 makes the picker re-encode the JPEG, which bakes in EXIF rotation.
    quality: 0.9,
    allowsEditing: false,
  };
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets[0]) return null;
  return result.assets[0].uri;
}
