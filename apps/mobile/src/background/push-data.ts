/**
 * Extracts our `{ type, ... }` payload from whatever shape a push arrives in.
 * Expo's Android delivery can nest the data as a JSON string (`dataString`, or `body` inside it),
 * so this tries each layer.
 */
export type LockheartPush =
  | { type: 'drawing'; drawingId: string }
  | { type: 'tap'; pattern: string; tapId?: string }
  | { type: 'love'; drawingId: string }
  | { type: 'chat'; messageId?: string }
  | { type: 'moment'; momentId?: string }
  | { type: 'opened'; drawingId: string }
  | { type: 'question' }
  | { type: 'kiss' }
  | { type: 'jar' }
  | { type: 'arrived'; voiceId?: string }
  | { type: 'paired' }
  | { type: 'couple_updated' };

const TYPES = ['drawing', 'love', 'opened', 'question', 'kiss', 'jar', 'tap', 'chat', 'arrived', 'moment', 'paired', 'couple_updated'];

export function parsePushData(input: unknown, depth = 0): LockheartPush | null {
  if (depth > 3 || input == null) return null;
  if (typeof input === 'string') {
    try {
      return parsePushData(JSON.parse(input), depth + 1);
    } catch {
      return null;
    }
  }
  if (typeof input !== 'object') return null;
  const o = input as Record<string, unknown>;
  if (typeof o.type === 'string' && TYPES.includes(o.type)) {
    if (['drawing', 'love', 'opened'].includes(o.type) && typeof o.drawingId !== 'string') return null;
    return o as LockheartPush;
  }
  for (const key of ['dataString', 'body', 'data']) {
    const found = parsePushData(o[key], depth + 1);
    if (found) return found;
  }
  return null;
}
