import LockScreenModule from './src/LockScreenModule';

export class LockScreenUnavailableError extends Error {
  constructor() {
    super('The LockScreen native module is not available. Rebuild the development build (expo run:android or eas build).');
  }
}

/** True when the native module is linked into this build. */
export const isLockScreenAvailable = LockScreenModule != null;

/**
 * Whether Android lets Lockheart run in the background without battery restrictions.
 * null when it can't be checked (native module missing in an old build).
 */
export function isBatteryUnrestricted(): boolean | null {
  if (!LockScreenModule || typeof LockScreenModule.isIgnoringBatteryOptimizations !== 'function') return null;
  try {
    return LockScreenModule.isIgnoringBatteryOptimizations();
  } catch {
    return null;
  }
}

/**
 * Sets the Android lock screen wallpaper.
 * @param base64 PNG or JPEG bytes as base64 (a data: URI prefix is accepted too).
 * Throws with code ERR_WALLPAPER_NOT_ALLOWED / ERR_INVALID_IMAGE / ERR_SET_WALLPAPER_FAILED.
 */
export async function setLockScreen(base64: string): Promise<number> {
  if (!LockScreenModule) throw new LockScreenUnavailableError();
  return LockScreenModule.setLockScreen(base64);
}
