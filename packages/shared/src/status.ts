/** "How are you feeling / what are you up to": one at a time, shown to the partner. `notice` follows their name in the notification. */
export const STATUSES = [
  { id: 'happy', label: 'Happy', kind: 'feeling', notice: 'is feeling happy' },
  { id: 'overjoyed', label: 'Over the moon', kind: 'feeling', notice: 'is over the moon' },
  { id: 'missing', label: 'Missing you', kind: 'feeling', notice: 'is missing you' },
  { id: 'sad', label: 'Sad', kind: 'feeling', notice: 'is feeling sad' },
  { id: 'upset', label: 'Upset', kind: 'feeling', notice: 'is upset' },
  { id: 'hungry', label: 'Hungry', kind: 'feeling', notice: 'is hungry' },
  { id: 'tired', label: 'Tired', kind: 'feeling', notice: 'is tired' },
  { id: 'sick', label: 'Sick', kind: 'feeling', notice: 'is feeling sick' },
  { id: 'hug', label: 'Need a hug', kind: 'feeling', notice: 'needs a hug' },
  { id: 'bored', label: 'Bored', kind: 'feeling', notice: 'is bored' },
  { id: 'cozy', label: 'Cozy', kind: 'feeling', notice: 'is feeling cozy' },
  { id: 'inlove', label: 'In love', kind: 'feeling', notice: 'is in love' },
  { id: 'eating', label: 'Eating', kind: 'doing', notice: 'is eating' },
  { id: 'out', label: 'Out', kind: 'doing', notice: 'is out' },
  { id: 'sleeping', label: 'Sleeping', kind: 'doing', notice: 'is going to sleep' },
  { id: 'family', label: 'With family', kind: 'doing', notice: 'is with family' },
  { id: 'working', label: 'Working', kind: 'doing', notice: 'is working' },
  { id: 'studying', label: 'Studying', kind: 'doing', notice: 'is studying' },
  // Was "Watching". The id stays, so saved statuses and phones with an older version keep working.
  { id: 'watching', label: 'Playing', kind: 'doing', notice: 'is playing' },
  { id: 'driving', label: 'On the way', kind: 'doing', notice: 'is on the way' },
  { id: 'together', label: 'Together', kind: 'doing', notice: 'is with you ♡' },
  { id: 'cooking', label: 'Cooking', kind: 'doing', notice: 'is cooking' },
  { id: 'break', label: 'Break', kind: 'doing', notice: 'is taking a break' },
  { id: 'selfcare', label: 'Selfcare', kind: 'doing', notice: 'is having some me time' },
] as const;

export type StatusId = (typeof STATUSES)[number]['id'];
export const STATUS_IDS = STATUSES.map((s) => s.id) as [StatusId, ...StatusId[]];

/** A status older than this says nothing about now, so it's no longer shown. */
export const STATUS_TTL_MS = 24 * 60 * 60_000;

export type Status = { id: StatusId; at: string };
