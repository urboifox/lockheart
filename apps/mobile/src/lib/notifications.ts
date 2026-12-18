import { DRAWING_CHANNEL_ID, TAP_PATTERNS, tapChannelId } from '@lockheart/shared';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { api } from './api';

/**
 * Creates one notification channel per "thinking of you" vibration pattern.
 * A channel's vibration pattern is fixed forever once created, so channel ids carry a version
 * (see packages/shared/src/patterns.ts) and outdated tap channels are deleted here.
 * Safe to run on every launch.
 */
export async function ensureNotificationChannels(): Promise<void> {
  const wanted = new Set<string>();
  for (const p of TAP_PATTERNS) {
    const id = tapChannelId(p.id);
    wanted.add(id);
    await Notifications.setNotificationChannelAsync(id, {
      name: `${p.emoji} ${p.label}`,
      description: `Thinking-of-you taps with the ${p.label.toLowerCase()} vibration`,
      importance: AndroidImportance.HIGH,
      vibrationPattern: [...p.vibration],
      enableVibrate: true,
      lightColor: '#E8456B',
      showBadge: false,
    });
  }
  await Notifications.setNotificationChannelAsync(DRAWING_CHANNEL_ID, {
    name: 'New drawings',
    importance: AndroidImportance.LOW,
    enableVibrate: false,
    showBadge: false,
  });
  await Notifications.setNotificationChannelAsync('default', {
    name: 'General',
    importance: AndroidImportance.DEFAULT,
  });
  const existing = await Notifications.getNotificationChannelsAsync();
  for (const ch of existing) {
    if (ch.id.startsWith('tap_') && !wanted.has(ch.id)) await Notifications.deleteNotificationChannelAsync(ch.id);
  }
}

export function getProjectId(): string | undefined {
  return Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

/** Asks for notification permission and registers this phone's Expo push token with the server. */
export async function registerForPush(): Promise<string | null> {
  try {
    await ensureNotificationChannels();
    let perm = await Notifications.getPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) perm = await Notifications.requestPermissionsAsync();
    if (!perm.granted) return null;
    const projectId = getProjectId();
    if (!projectId) {
      console.warn('[push] No EAS projectId yet (run `eas init`, see SETUP.md). Push is disabled until then.');
      return null;
    }
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api.putPushToken(token);
    return token;
  } catch (err) {
    // Typically: google-services.json / FCM credentials not set up yet (see SETUP.md).
    console.warn('[push] registration failed', err);
    return null;
  }
}
