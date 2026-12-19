/** "How are you feeling / what are you up to": one at a time, shown to the partner. */
export const STATUSES = [
  { id: 'happy', label: 'Happy', kind: 'feeling' },
  { id: 'overjoyed', label: 'Over the moon', kind: 'feeling' },
  { id: 'missing', label: 'Missing you', kind: 'feeling' },
  { id: 'sad', label: 'Sad', kind: 'feeling' },
  { id: 'upset', label: 'Upset', kind: 'feeling' },
  { id: 'hungry', label: 'Hungry', kind: 'feeling' },
  { id: 'tired', label: 'Tired', kind: 'feeling' },
  { id: 'sick', label: 'Sick', kind: 'feeling' },
  { id: 'eating', label: 'Eating', kind: 'doing' },
  { id: 'out', label: 'Out', kind: 'doing' },
  { id: 'sleeping', label: 'Sleeping', kind: 'doing' },
  { id: 'family', label: 'With family', kind: 'doing' },
  { id: 'working', label: 'Working', kind: 'doing' },
  { id: 'studying', label: 'Studying', kind: 'doing' },
  { id: 'watching', label: 'Watching', kind: 'doing' },
  { id: 'driving', label: 'On the way', kind: 'doing' },
] as const;

export type StatusId = (typeof STATUSES)[number]['id'];
export const STATUS_IDS = STATUSES.map((s) => s.id) as [StatusId, ...StatusId[]];

/** A status older than this says nothing about now, so it's no longer shown. */
export const STATUS_TTL_MS = 24 * 60 * 60_000;

export type Status = { id: StatusId; at: string };
