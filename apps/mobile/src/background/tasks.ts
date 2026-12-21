import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { AppState } from 'react-native';
import Receipt from '../../modules/receipt';
import { API_URL } from '../lib/config';
import { isChatOpen } from '../lib/live';
import { handlePush } from './handle-push';
import { parsePushData } from './push-data';

/**
 * Background push task. Runs when a data-only push arrives while the app is in the background
 * or closed (Android starts a headless JS runtime for it). Must be defined at module scope,
 * which is why it's imported from the app entry (index.ts).
 */
export const BACKGROUND_NOTIFICATION_TASK = 'LOCKHEART_BACKGROUND_NOTIFICATION';

TaskManager.defineTask<Notifications.NotificationTaskPayload>(BACKGROUND_NOTIFICATION_TASK, async ({ data, error }) => {
  if (error) {
    console.warn('[task] error', error);
    return Notifications.BackgroundNotificationTaskResult.Failed;
  }
  const msg = parsePushData(data);
  if (!msg) return Notifications.BackgroundNotificationTaskResult.NoData;
  try {
    await handlePush(msg);
    return Notifications.BackgroundNotificationTaskResult.NewData;
  } catch (err) {
    console.warn('[task] failed', err);
    return Notifications.BackgroundNotificationTaskResult.Failed;
  }
});

Notifications.registerTaskAsync(BACKGROUND_NOTIFICATION_TASK).catch((err) =>
  console.warn('[task] register failed', err),
);

if (API_URL) Receipt?.setServer(API_URL);

// Foreground presentation: show the banner, silently (no sound also means no vibration: use-app-sync buzzes taps itself);
// never show data-only ones.
Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    // No banner for a message you're already looking at.
    const reading = isChatOpen() && AppState.currentState === 'active' && parsePushData(n.request.content.data)?.type === 'chat';
    const visible = !reading && !!(n.request.content.title || n.request.content.body);
    return { shouldShowBanner: visible, shouldShowList: visible, shouldPlaySound: false, shouldSetBadge: false };
  },
});
