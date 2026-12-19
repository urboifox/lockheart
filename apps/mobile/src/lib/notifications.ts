import { CHAT_CHANNEL_ID, DRAWING_CHANNEL_ID, HEARTBEAT, tapChannelId } from '@lockheart/shared';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { api } from './api';
import { mayAsk, withPopup } from './ask-once';
import { ensureReminderChannel, NOTIFICATION_SOUND } from './reminders';

/**
 * Creates the notification channels. The "thinking of you" channel carries the heartbeat vibration;
 * a channel's vibration is fixed forever once created, so its id has a version
 * (see packages/shared/src/patterns.ts) and outdated tap channels are deleted here.
 * Safe to run on every launch.
 */
export async function ensureNotificationChannels(): Promise<void> {
  const tapId = tapChannelId();
  await Notifications.setNotificationChannelAsync(tapId, {
    name: 'Thinking of you',
    description: 'Your partner tapped the heart. Buzzes like a heartbeat.',
    importance: AndroidImportance.HIGH,
    vibrationPattern: [...HEARTBEAT.vibration],
    enableVibrate: true,
    sound: NOTIFICATION_SOUND,
    lightColor: '#E8456B',
    showBadge: false,
  });
  await Notifications.setNotificationChannelAsync(DRAWING_CHANNEL_ID, {
    name: 'New drawings',
    importance: AndroidImportance.LOW,
    enableVibrate: false,
    showBadge: false,
  });
  await Notifications.setNotificationChannelAsync(CHAT_CHANNEL_ID, {
    name: 'Messages',
    description: 'Chat messages from your partner.',
    importance: AndroidImportance.HIGH,
    vibrationPattern: [0, 180],
    enableVibrate: true,
    sound: NOTIFICATION_SOUND,
    lightColor: '#E8456B',
  });
  await Notifications.setNotificationChannelAsync('default', {
    name: 'General',
    importance: AndroidImportance.DEFAULT,
  });
  await ensureReminderChannel();
  const existing = await Notifications.getNotificationChannelsAsync();
  for (const ch of existing) {
    if (ch.id.startsWith('tap_') && ch.id !== tapId) await Notifications.deleteNotificationChannelAsync(ch.id);
  }
}

let pushReady = false;
/** True once this phone registered a push token with the server (pushes will reach it when closed). */
export const isPushReady = () => pushReady;

export function getProjectId(): string | undefined {
  return Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

/** Asks for notification permission and registers this phone's Expo push token with the server. */
export async function registerForPush(): Promise<string | null> {
  try {
    await ensureNotificationChannels();
    let perm = await Notifications.getPermissionsAsync();
    if (!perm.granted && perm.canAskAgain && mayAsk('notifications')) {
      perm = await withPopup(() => Notifications.requestPermissionsAsync());
    }
    if (!perm.granted) return null;
    const projectId = getProjectId();
    if (!projectId) {
      console.warn('[push] No EAS projectId yet (run `eas init`, see SETUP.md). Push is disabled until then.');
      return null;
    }
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    // Tell the server which heartbeat channel (and so which sound) this phone has.
    await api.putPushToken(token, tapChannelId());
    pushReady = true;
    return token;
  } catch (err) {
    // Typically: google-services.json / FCM credentials not set up yet (see SETUP.md).
    console.warn('[push] registration failed', err);
    return null;
  }
}
