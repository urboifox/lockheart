import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { handlePush } from '../background/handle-push';
import { parsePushData } from '../background/push-data';
import { useAuth } from './auth';
import { syncLatestDrawing } from './lockscreen';
import { reportLocation } from './location';
import { ensureNotificationChannels, registerForPush } from './notifications';
import { refreshWidget } from './widget';

/**
 * Everything that should happen when the app is opened (or comes back to the foreground):
 * register for push, report location, catch up on a drawing whose push was missed (Doze),
 * and refresh the widget. Also listens for pushes while the app is open.
 */
export function useAppSync() {
  const { status, me, refreshMe } = useAuth();
  const signedIn = status === 'signedIn';
  const paired = signedIn && me.paired;
  const pushRegistered = useRef(false);

  // Channels exist from the very first launch.
  useEffect(() => {
    ensureNotificationChannels().catch((e) => console.warn('[channels]', e));
  }, []);

  useEffect(() => {
    if (!signedIn) {
      pushRegistered.current = false;
      return;
    }
    let cancelled = false;
    const run = async () => {
      if (!pushRegistered.current) {
        pushRegistered.current = (await registerForPush()) != null;
      }
      if (!paired || cancelled) return;
      await reportLocation({ prompt: true });
      await syncLatestDrawing().catch((e) => console.warn('[sync] lock screen', e));
      await refreshWidget();
    };
    void run();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void run();
    });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [signedIn, paired]);

  useEffect(() => {
    if (!signedIn) return;
    const sub = Notifications.addNotificationReceivedListener((n) => {
      const msg = parsePushData(n.request.content.data) ?? parsePushData(n.request.trigger);
      if (!msg) return;
      if (msg.type === 'paired') void refreshMe();
      void handlePush(msg);
    });
    return () => sub.remove();
  }, [signedIn, refreshMe]);
}
