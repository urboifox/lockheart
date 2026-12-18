import { File, Paths } from 'expo-file-system';
import { isLockScreenAvailable, setLockScreen } from '../../modules/lock-screen';
import { api } from './api';
import { API_URL } from './config';
import { getAutoLockScreen, getLastAppliedDrawingId, setLastAppliedDrawingId } from './prefs';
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
 * Makes sure the newest drawing from the partner is on the lock screen.
 * Pushes can be delayed or dropped (Doze), so this runs on every app open as well as from the push task.
 * Concurrent calls share one run.
 */
export function syncLatestDrawing(knownId?: string) {
  running ??= (async () => {
    try {
      if (!(await getAutoLockScreen())) return 'disabled' as const;
      const latestId = knownId ?? (await api.latestDrawing()).drawing?.id;
      if (!latestId) return 'none' as const;
      if (latestId === (await getLastAppliedDrawingId())) return 'up-to-date' as const;
      await applyDrawingToLockScreen(latestId);
      return 'applied' as const;
    } finally {
      running = null;
    }
  })();
  return running;
}
