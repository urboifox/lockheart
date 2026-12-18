import * as Location from 'expo-location';
import { api } from './api';

/**
 * Sends the phone's last known position to the server (used only for the distance between you).
 * Never prompts from the background: `prompt` is true only when the app is in the foreground.
 */
export async function reportLocation({ prompt }: { prompt: boolean }): Promise<boolean> {
  try {
    let perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted && prompt && perm.canAskAgain) perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return false;
    let pos = await Location.getLastKnownPositionAsync({ maxAge: 6 * 60 * 60 * 1000 });
    if (!pos && prompt) pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
    if (!pos) return false;
    await api.putLocation(pos.coords.latitude, pos.coords.longitude);
    return true;
  } catch (err) {
    console.warn('[location]', err);
    return false;
  }
}
