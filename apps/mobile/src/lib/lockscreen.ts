import { File, Paths } from 'expo-file-system';
import { isLockScreenAvailable, setLockScreen } from '../../modules/lock-screen';
import { api } from './api';
import { API_URL } from './config';
import { getAutoLockScreen, getHandledSentAt, getLastAppliedDrawingId, setHandledSentAt, setLastAppliedDrawingId } from './prefs';
import { getToken } from './session';

export { isLockScreenAvailable };

/** Downloads a drawing's full PNG (authenticated) and sets it as this phone's lock screen. */
export async function applyDrawingToLockScreen(drawingId: string): Promise<void> {
  const token = await getToken();
  if (!token) throw new Error('Not signed in');
  const dest = new File(Paths.cache, `lock-${drawingId}.png`);
  try {
    const file = await File.downloadFileAsync(`${API_URL}/drawings/${drawingId}/image`, dest, {
      headers: { Authorization: `Bearer ${token}` },
      idempotent: true,
    });
    await setLockScreen(await file.base64());
    await setLastAppliedDrawingId(drawingId);
  } finally {
    try {
      if (dest.exists) dest.delete();
    } catch {}
  }
}

let running: Promise<'applied' | 'up-to-date' | 'none' | 'disabled'> | null = null;

/**
 * Puts the partner's newest drawing on the lock screen, once per time it was sent. After that the
 * lock screen is yours: an older drawing you pick stays until they send something new.
 * Pushes can be delayed or dropped (Doze), so this runs on every app open as well as from the push task.
 * Concurrent calls share one run.
 */
export function syncLatestDrawing() {
  running ??= (async () => {
    try {
      if (!(await getAutoLockScreen())) return 'disabled' as const;
      const { drawing } = await api.latestDrawing();
      if (!drawing) return 'none' as const;
      const handled = await getHandledSentAt();
      // ISO times from the server compare as text. Older than handled: the newest one was deleted.
      if (handled && drawing.sentAt <= handled) return 'up-to-date' as const;
      // First run after updating from a build that only remembered the drawing it last set.
      const alreadyOn = !handled && drawing.id === (await getLastAppliedDrawingId());
      if (!alreadyOn) await applyDrawingToLockScreen(drawing.id);
      await setHandledSentAt(drawing.sentAt);
      if (alreadyOn) return 'up-to-date' as const;
      return 'applied' as const;
    } finally {
      running = null;
    }
  })();
  return running;
}
