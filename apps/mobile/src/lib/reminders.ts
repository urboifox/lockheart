import * as Notifications from 'expo-notifications';
import { AndroidImportance, SchedulableTriggerInputTypes } from 'expo-notifications';
import { getJson, getString, setString } from './kv';

/**
 * Local reminders for the countdown date: 7 days before, 1 day before and on the day, at 9:00 on
 * this phone. Scheduled on the phone itself (each of you gets them), so no server clock or time zone
 * is involved. Re-done whenever the date or its name changes; works from the headless widget task too.
 */

/** Lockheart's own notification sound (assets/sounds, bundled by the expo-notifications plugin). */
export const NOTIFICATION_SOUND = 'notification.wav';
/** v3: new, softer sound. A channel's sound is fixed once created, hence the new id. */
export const REMINDER_CHANNEL_ID = 'our_dates_v3';
const OLD_REMINDER_CHANNELS = ['our_dates', 'our_dates_v2'];
const KEY = 'countdownReminders';
const IDS_KEY = 'countdownReminderIds';
const HOUR = 9;

export async function ensureReminderChannel(): Promise<void> {
  await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
    name: 'Our dates',
    description: 'A week before, the day before, and on the day of your countdown date.',
    importance: AndroidImportance.DEFAULT,
    sound: NOTIFICATION_SOUND,
    showBadge: false,
  });
  for (const id of OLD_REMINDER_CHANNELS) await Notifications.deleteNotificationChannelAsync(id).catch(() => {});
}

function at(date: string, daysBefore: number): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d - daysBefore, HOUR, 0, 0);
}

/** Brings the scheduled reminders in line with the couple's countdown (null = none). */
export async function syncCountdownReminders(date: string | null, label: string | null): Promise<void> {
  // The channel is part of the key so reminders scheduled on an older channel get redone.
  const want = date ? `${date}|${label ?? ''}|${REMINDER_CHANNEL_ID}` : '';
  if ((await getString(KEY)) === want) return; // already scheduled for this date and name

  for (const id of (await getJson<string[]>(IDS_KEY)) ?? []) {
    await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
  }
  const ids: string[] = [];
  if (date) {
    await ensureReminderChannel();
    const name = label?.trim() || 'your date';
    const plan: [number, string][] = [
      [7, `One week until ${name} ♡`],
      [1, `Tomorrow is ${name} ♡`],
      [0, `Today is ${name} ♡`],
    ];
    for (const [daysBefore, title] of plan) {
      const when = at(date, daysBefore);
      if (when.getTime() <= Date.now()) continue;
      ids.push(
        await Notifications.scheduleNotificationAsync({
          content: { title, data: { type: 'countdown' } },
          trigger: { type: SchedulableTriggerInputTypes.DATE, date: when, channelId: REMINDER_CHANNEL_ID },
        }),
      );
    }
  }
  await setString(IDS_KEY, JSON.stringify(ids));
  await setString(KEY, want);
}
