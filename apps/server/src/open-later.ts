import type { DrawingPushData, OpenedPushData } from '@lockheart/shared';
import type { Deps } from './context';
import { partnerPushTokens } from './couples';

/**
 * Announces open-when drawings whose moment has come. The drawing itself becomes visible by its time
 * alone; this only tells the partner's phone, so a restart or a late run never loses one.
 */
export async function announceOpened(deps: Deps): Promise<number> {
  // Claimed in one statement, so each one is announced once.
  const rows = await deps.sql<{ id: string; couple_id: string; sender_user_id: string | null }[]>`
    UPDATE drawings SET announced_at = now()
    WHERE open_at <= now() AND announced_at IS NULL AND deleted_at IS NULL
    RETURNING id, couple_id, sender_user_id`;
  for (const row of rows) {
    const members = await deps.sql<{ id: string; username: string; display_name: string | null }[]>`
      SELECT id, username, display_name FROM users WHERE couple_id = ${row.couple_id}`;
    const sender = members.find((m) => m.id === row.sender_user_id);
    const partner = members.find((m) => m.id !== row.sender_user_id);
    if (!sender || !partner) continue;
    const tokens = await partnerPushTokens(deps, partner.id);
    const drawing: DrawingPushData = { type: 'drawing', drawingId: row.id };
    const opened: OpenedPushData = { type: 'opened', drawingId: row.id };
    await deps.pusher.send([
      // The silent one puts it on the lock screen, the other one is the notification.
      ...tokens.map((to) => ({ to, data: drawing, priority: 'high' as const, ttl: 60 * 60 * 24 })),
      ...tokens.map((to) => ({
        to,
        data: opened,
        title: `${sender.display_name ?? sender.username} left this for you ♡`,
        body: 'A drawing just opened',
        channelId: 'default',
        priority: 'high' as const,
        ttl: 60 * 60 * 24,
      })),
    ]);
  }
  return rows.length;
}

/** Checks every few seconds; returns a function that stops it. */
export function startAnnouncing(deps: Deps, everyMs = 10_000): () => void {
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    announceOpened(deps)
      .catch((err) => console.error('[open-later]', err))
      .finally(() => (busy = false));
  }, everyMs);
  return () => clearInterval(timer);
}
