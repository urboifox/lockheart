import { api } from '../lib/api';
import { getString, setString } from '../lib/kv';

/** Same rhythm as the button in the app: one heartbeat, then a short pause before the next. */
export const HEART_COOLDOWN_MS = 2400;
const KEY = 'heartWidgetSentAt';

/**
 * Sends a heartbeat from the widget. Returns 'cooldown' if one was just sent (taps are ignored
 * while the widget shows "Sent"). The time is stored, so this holds across headless runs.
 */
export async function sendHeartFromWidget(): Promise<'sent' | 'cooldown' | 'error'> {
  const last = Number((await getString(KEY)) ?? 0);
  if (Date.now() - last < HEART_COOLDOWN_MS) return 'cooldown';
  await setString(KEY, String(Date.now()));
  try {
    await api.tap();
    return 'sent';
  } catch {
    await setString(KEY, null);
    return 'error';
  }
}
