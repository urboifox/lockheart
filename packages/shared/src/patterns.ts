/**
 * "Thinking of you" vibration patterns.
 *
 * Android vibration patterns are [wait, buzz, wait, buzz, ...] in milliseconds.
 * An Android notification channel's vibration pattern can never change after creation,
 * so each pattern gets its own channel, and the channel id carries a version suffix.
 * If you ever change a pattern's timings, bump its `version` so a new channel is created.
 */
export const TAP_PATTERNS = [
  {
    id: 'heartbeat',
    label: 'Heartbeat',
    emoji: '💓',
    version: 1,
    vibration: [0, 120, 120, 220, 600, 120, 120, 220],
  },
  {
    id: 'three_taps',
    label: 'Three quick taps',
    emoji: '👆',
    version: 1,
    vibration: [0, 80, 120, 80, 120, 80],
  },
  {
    id: 'long_hug',
    label: 'Long hug',
    emoji: '🤗',
    version: 1,
    vibration: [0, 1400],
  },
  {
    id: 'butterflies',
    label: 'Butterflies',
    emoji: '🦋',
    version: 1,
    vibration: [0, 40, 60, 40, 60, 40, 60, 40, 60, 40, 60, 40, 60, 40],
  },
  {
    id: 'i_love_you',
    label: 'I · love · you',
    emoji: '❤️',
    version: 1,
    vibration: [0, 200, 400, 200, 150, 200, 150, 200, 400, 200, 150, 200, 150, 200],
  },
] as const;

export type TapPattern = (typeof TAP_PATTERNS)[number];
export type TapPatternId = TapPattern['id'];

export const TAP_PATTERN_IDS = TAP_PATTERNS.map((p) => p.id) as unknown as readonly [
  TapPatternId,
  ...TapPatternId[],
];

export const DEFAULT_TAP_PATTERN: TapPatternId = 'heartbeat';

export function getTapPattern(id: string): TapPattern {
  return TAP_PATTERNS.find((p) => p.id === id) ?? TAP_PATTERNS[0];
}

/** Android notification channel id for a tap pattern (shared by server and app). */
export function tapChannelId(id: string): string {
  const p = getTapPattern(id);
  return `tap_${p.id}_v${p.version}`;
}

/** Channel for the (rare) visible "new drawing" fallback notification. */
export const DRAWING_CHANNEL_ID = 'drawings_v1';
