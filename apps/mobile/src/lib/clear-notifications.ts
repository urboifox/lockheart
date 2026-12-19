import * as Notifications from 'expo-notifications';
import { parsePushData } from '../background/push-data';

/**
 * Takes messages and reactions out of the notification shade. Everything else stays there.
 * Android sometimes hands a notification back without its data; then the title tells: only chat ones are just `name`.
 */
export async function clearChatNotifications(name: string): Promise<void> {
  try {
    const shown = await Notifications.getPresentedNotificationsAsync();
    const chat = shown.filter((n) => {
      const type = (parsePushData(n.request.content.data) ?? parsePushData(n.request.trigger))?.type;
      return type ? type === 'chat' : n.request.content.title === name;
    });
    await Promise.all(chat.map((n) => Notifications.dismissNotificationAsync(n.request.identifier)));
  } catch (err) {
    console.warn('[notifications] clear failed', err);
  }
}
