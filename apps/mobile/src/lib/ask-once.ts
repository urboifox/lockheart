import { AppState } from 'react-native';

/**
 * Lets each system popup (permission, "turn on location") come up once per visit to the app.
 *
 * Android's popups send the app to the background and back, so closing one looks exactly like
 * reopening the app. Without this, "No thanks" would bring the same popup straight back, forever.
 * Leaving the app while none of our popups is open ends the visit, so the next open may ask again.
 * Some phones pause the app once more right after a popup closes, so that moment doesn't count.
 */
const asked = new Set<string>();
let open = 0;
let closedAt = 0;
const SETTLE_MS = 2000;

/** True while one of our system popups is open or has only just closed. */
export const popupBusy = () => open > 0 || Date.now() - closedAt <= SETTLE_MS;

AppState.addEventListener('change', (state) => {
  if (state === 'background' && !popupBusy()) asked.clear();
});

/** Whether this popup may be shown now. Saying yes uses up its turn for this visit. */
export function mayAsk(popup: string): boolean {
  if (asked.has(popup)) return false;
  asked.add(popup);
  return true;
}

/** Runs something that may show a system popup. */
export async function withPopup<T>(fn: () => Promise<T>): Promise<T> {
  open++;
  try {
    return await fn();
  } finally {
    open--;
    closedAt = Date.now();
  }
}
