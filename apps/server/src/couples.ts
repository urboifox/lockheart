import { LEGACY_TAP_CHANNEL_ID, STATUS_IDS, STATUS_TTL_MS, type Status, type StatusId } from '@lockheart/shared';
import type { Deps, UserRow } from './context';
import { ApiError } from './http';

export type MemberRow = UserRow & { status: string | null; status_at: Date | null; chat_read_at: Date | null; chat_delivered_at: Date | null };
export type StoredFiles = { storage_key: string | null; thumb_key: string | null };

export async function coupleMembers(deps: Deps, coupleId: string) {
  return deps.sql<MemberRow[]>`
    SELECT id, username, display_name, couple_id, last_lat, last_lng, location_updated_at, status, status_at, chat_read_at, chat_delivered_at
    FROM users WHERE couple_id = ${coupleId} ORDER BY created_at`;
}

/** Returns the caller's couple and partner, or throws 403 if not paired. */
export async function requirePaired(deps: Deps, user: UserRow) {
  if (!user.couple_id) throw new ApiError(403, 'not_paired');
  const members = await coupleMembers(deps, user.couple_id);
  const partner = members.find((m) => m.id !== user.id);
  if (!partner) throw new ApiError(403, 'not_paired');
  return { coupleId: user.couple_id, partner };
}

export async function partnerPushTokens(deps: Deps, partnerId: string): Promise<string[]> {
  const rows = await deps.sql<{ expo_push_token: string }[]>`
    SELECT expo_push_token FROM sessions WHERE user_id = ${partnerId} AND expo_push_token IS NOT NULL`;
  return rows.map((r) => r.expo_push_token);
}

/** Partner's phones with the heartbeat channel each one has (older builds: the original channel). */
export async function partnerTapTargets(deps: Deps, partnerId: string): Promise<{ to: string; channelId: string }[]> {
  const rows = await deps.sql<{ expo_push_token: string; tap_channel: string | null }[]>`
    SELECT expo_push_token, tap_channel FROM sessions WHERE user_id = ${partnerId} AND expo_push_token IS NOT NULL`;
  return rows.map((r) => ({ to: r.expo_push_token, channelId: r.tap_channel ?? LEGACY_TAP_CHANNEL_ID }));
}

/** Lets the partner's app and widgets refresh, without a visible notification. */
export async function notifyCoupleUpdated(deps: Deps, coupleId: string, userId: string) {
  const tokens = await deps.sql<{ expo_push_token: string }[]>`
    SELECT s.expo_push_token FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE u.couple_id = ${coupleId} AND u.id <> ${userId} AND s.expo_push_token IS NOT NULL`;
  await deps.pusher.send(
    tokens.map((t) => ({ to: t.expo_push_token, data: { type: 'couple_updated' }, priority: 'normal' as const })),
  );
}

export function toStatus(row: { status: string | null; status_at: Date | null }): Status | null {
  if (!row.status || !row.status_at || Date.now() - row.status_at.getTime() > STATUS_TTL_MS) return null;
  if (!(STATUS_IDS as string[]).includes(row.status)) return null;
  return { id: row.status as StatusId, at: row.status_at.toISOString() };
}

export async function deleteFiles(deps: Deps, rows: StoredFiles[]) {
  for (const row of rows) {
    for (const key of [row.storage_key, row.thumb_key]) {
      if (key) await deps.storage.delete(key).catch((e) => console.error('[storage] delete failed', e));
    }
  }
}
