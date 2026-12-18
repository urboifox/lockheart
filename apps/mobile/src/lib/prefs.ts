import { getString, setString } from './kv';

/** Whether drawings from the partner are put on the lock screen automatically (default on). */
export async function getAutoLockScreen(): Promise<boolean> {
  return (await getString('autoLockScreen')) !== 'false';
}
export const setAutoLockScreen = (on: boolean) => setString('autoLockScreen', on ? 'true' : 'false');

/** Id of the drawing most recently applied to this phone's lock screen. */
export const getLastAppliedDrawingId = () => getString('lastAppliedDrawing');
export const setLastAppliedDrawingId = (id: string | null) => setString('lastAppliedDrawing', id);

/** Id of the newest "thinking of you" tap this phone has already buzzed for. */
export const getLastSeenTap = () => getString('lastSeenTap');
export const markTapSeen = (id: string) => setString('lastSeenTap', id);
