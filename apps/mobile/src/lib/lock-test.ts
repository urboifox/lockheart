import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { setLockScreen } from '../../modules/lock-screen';

/** Sets the bundled test image as the lock screen: checks the native module end to end, no server needed. */
export async function setTestLockScreen(): Promise<void> {
  const asset = Asset.fromModule(require('../../assets/images/lock-test.png'));
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('Could not load the bundled test image');
  await setLockScreen(await new File(asset.localUri).base64());
}
