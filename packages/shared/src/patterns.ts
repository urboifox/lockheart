/**
 * The "thinking of you" vibration: a heartbeat.
 *
 * Android vibration patterns are [wait, buzz, wait, buzz, ...] in milliseconds.
 * A notification channel's vibration can never change after it's created, so the channel id
 * carries a version. If you change the timings, bump `version` so a new channel is made.
 */
export const HEARTBEAT = {
  id: 'heartbeat',
  label: 'Heartbeat',
  version: 2,
  // lub-dub ... lub-dub
  vibration: [0, 90, 110, 170, 560, 90, 110, 170],
} as const;

export const TAP_PATTERNS = [HEARTBEAT] as const;
export type TapPatternId = (typeof TAP_PATTERNS)[number]['id'];
export const TAP_PATTERN_IDS = ['heartbeat'] as const;
export const DEFAULT_TAP_PATTERN: TapPatternId = 'heartbeat';

export function getTapPattern(_id?: string) {
  return HEARTBEAT;
}

/** Android notification channel id for taps (shared by server and app). */
export function tapChannelId(_id?: string): string {
  return `tap_${HEARTBEAT.id}_v${HEARTBEAT.version}`;
}

/** Channel for the (rare) visible "new drawing" fallback notification. */
export const DRAWING_CHANNEL_ID = 'drawings_v1';
