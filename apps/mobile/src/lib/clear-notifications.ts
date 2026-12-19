import * as Notifications from 'expo-notifications';
import { parsePushData } from '../background/push-data';

/** Takes messages and reactions out of the notification shade. Everything else stays there. */
export async function clearChatNotifications(): Promise<void> {
  try {
    const shown = await Notifications.getPresentedNotificationsAsync();
    const chat = shown.filter((n) => (parsePushData(n.request.content.data) ?? parsePushData(n.request.trigger))?.type === 'chat');
    await Promise.all(chat.map((n) => Notifications.dismissNotificationAsync(n.request.identifier)));
  } catch (err) {
    console.warn('[notifications] clear failed', err);
  }
}
