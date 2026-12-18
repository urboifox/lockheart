import { Expo, type ExpoPushMessage } from 'expo-server-sdk';
import type { Sql } from './db';

export type PushMessage = {
  to: string;
  data: Record<string, unknown>;
  title?: string;
  body?: string;
  channelId?: string;
  priority?: 'default' | 'normal' | 'high';
  ttl?: number;
};

export interface Pusher {
  send(messages: PushMessage[]): Promise<void>;
}

/** Sends through Expo's push service and clears tokens Expo reports as no longer registered. */
export function createExpoPusher(sql: Sql, accessToken?: string): Pusher {
  const expo = new Expo({ accessToken });
  return {
    async send(messages) {
      const valid = messages.filter((m) => Expo.isExpoPushToken(m.to));
      if (!valid.length) return;
      for (const chunk of expo.chunkPushNotifications(valid as ExpoPushMessage[])) {
        try {
          const tickets = await expo.sendPushNotificationsAsync(chunk);
          for (let i = 0; i < tickets.length; i++) {
            const t = tickets[i]!;
            if (t.status === 'error') {
              console.warn('[push] ticket error', t.message, t.details);
              if (t.details?.error === 'DeviceNotRegistered') {
                const token = (chunk[i]!.to as string) ?? '';
                await sql`UPDATE sessions SET expo_push_token = NULL WHERE expo_push_token = ${token}`;
              }
            }
          }
        } catch (err) {
          console.error('[push] send failed', err);
        }
      }
    },
  };
}

/** Records messages instead of sending them (tests, or PUSH_DISABLED=true). */
export class MemoryPusher implements Pusher {
  sent: PushMessage[] = [];
  async send(messages: PushMessage[]) {
    this.sent.push(...messages);
    for (const m of messages) console.log('[push:disabled]', JSON.stringify(m));
  }
}
