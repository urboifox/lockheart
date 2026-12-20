import * as Location from 'expo-location';
import { api } from './api';
import { mayAsk, withPopup } from './ask-once';
import { getString, setString } from './kv';

/** The last place your partner's phone was told to look at (about a kilometre exact). */
const PLACE = 'place';

/**
 * Sends the phone's last known position to the server (used only for the distance between you).
 * Never prompts from the background: `prompt` is true only when the app is in the foreground,
 * and each popup comes once per visit (see ask-once).
 */
export async function reportLocation({ prompt }: { prompt: boolean }): Promise<boolean> {
  try {
    let perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted && prompt && perm.canAskAgain && mayAsk('location-permission')) {
      perm = await withPopup(() => Location.requestForegroundPermissionsAsync());
    }
    if (!perm.granted) return false;
    let pos = await Location.getLastKnownPositionAsync({ maxAge: 6 * 60 * 60 * 1000 });
    if (!pos && prompt) {
      // With location off, this shows Android's "turn on location" popup.
      const ask = mayAsk('turn-on-location');
      if (!ask && !(await Location.hasServicesEnabledAsync())) return false;
      pos = await withPopup(() =>
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low, mayShowUserSettingsDialog: ask }),
      );
    }
    if (!pos) return false;
    const before = await getString(PLACE);
    const next = await api.putLocation(pos.coords.latitude, pos.coords.longitude, before);
    if (next !== before) await setString(PLACE, next);
    return true;
  } catch (err) {
    console.warn('[location]', err);
    return false;
  }
}
