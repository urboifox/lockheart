import { usePathname } from 'expo-router';
import * as Updates from 'expo-updates';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { popupBusy } from './ask-once';
import { getString, setString } from './kv';

/** Don't ask the update server more often than this. */
const CHECK_EVERY_MS = 10 * 60_000;
const APPLIED_KEY = 'reloadedIntoUpdate';
let lastCheck = 0;

/**
 * Keeps over-the-air updates moving. expo-updates only checks when the app's process starts, and
 * Android keeps that process alive for widgets and pushes even after the app is swiped away, so a
 * phone could run old code for days. This checks on every open, and switches to a downloaded
 * update the next time the app is opened on the home screen (never in the middle of a drawing).
 */
export function useAutoUpdate() {
  const { isUpdatePending, downloadedUpdate } = Updates.useUpdates();
  const pathname = usePathname();
  const now = useRef({ pending: isUpdatePending, id: downloadedUpdate?.updateId, pathname });
  useEffect(() => {
    now.current = { pending: isUpdatePending, id: downloadedUpdate?.updateId, pathname };
  });

  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return;
    const opened = async () => {
      const { pending, id } = now.current;
      if (pending) {
        // Once per update: if it can't start, Android falls back to the old one and we leave it there.
        if (!id || (await getString(APPLIED_KEY)) === id) return;
        if (now.current.pathname !== '/' || popupBusy() || AppState.currentState !== 'active') return;
        await setString(APPLIED_KEY, id);
        await Updates.reloadAsync();
        return;
      }
      if (Date.now() - lastCheck < CHECK_EVERY_MS) return;
      lastCheck = Date.now();
      if ((await Updates.checkForUpdateAsync()).isAvailable) await Updates.fetchUpdateAsync();
    };
    const run = () => void opened().catch((e) => console.warn('[update]', e));
    run();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') run();
    });
    return () => sub.remove();
  }, []);
}
