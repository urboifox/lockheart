import { DEFAULT_TAP_PATTERN, TAP_PATTERNS, type TapPatternId } from '@lockheart/shared';
import { getString, setString } from './kv';

export async function getTapPattern(): Promise<TapPatternId> {
  const v = await getString('tapPattern');
  return (TAP_PATTERNS.find((p) => p.id === v)?.id ?? DEFAULT_TAP_PATTERN) as TapPatternId;
}
export const setTapPattern = (id: TapPatternId) => setString('tapPattern', id);

/** Whether drawings from the partner are put on the lock screen automatically (default on). */
export async function getAutoLockScreen(): Promise<boolean> {
  return (await getString('autoLockScreen')) !== 'false';
}
export const setAutoLockScreen = (on: boolean) => setString('autoLockScreen', on ? 'true' : 'false');

/** Id of the drawing most recently applied to this phone's lock screen. */
export const getLastAppliedDrawingId = () => getString('lastAppliedDrawing');
export const setLastAppliedDrawingId = (id: string | null) => setString('lastAppliedDrawing', id);
