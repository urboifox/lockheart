import * as ImagePicker from 'expo-image-picker';
import { Alert } from 'react-native';

/** Picks a photo from the gallery or camera. Returns a local file uri, or null if cancelled. */
export async function pickPhoto(source: 'library' | 'camera'): Promise<string | null> {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Camera permission needed', 'Allow camera access in Settings to take a photo to draw on.');
      return null;
    }
  }
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    // < 1 makes the picker re-encode the JPEG, which bakes in EXIF rotation.
    quality: 0.9,
    allowsEditing: false,
  };
  const result =
    source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets[0]) return null;
  return result.assets[0].uri;
}
