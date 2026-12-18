import { Skia } from '@shopify/react-native-skia';
import { Asset } from 'expo-asset';
import { setLockScreen } from '../../modules/lock-screen';

/** Sets the bundled test image as the lock screen: checks the native module end to end, no server needed. */
export async function setTestLockScreen(): Promise<void> {
  const asset = Asset.fromModule(require('../../assets/images/lock-test.png'));
  await asset.downloadAsync();
  // Release builds keep bundled images inside the APK (not as plain files), so read them with Skia,
  // which understands asset URIs, instead of the file system.
  const data = await Skia.Data.fromURI(asset.localUri ?? asset.uri);
  const image = Skia.Image.MakeImageFromEncoded(data);
  if (!image) throw new Error('Could not load the bundled test image');
  await setLockScreen(image.encodeToBase64());
}
