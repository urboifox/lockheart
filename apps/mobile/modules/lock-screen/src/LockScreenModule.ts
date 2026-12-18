import { NativeModule, requireOptionalNativeModule } from 'expo';

declare class LockScreenNativeModule extends NativeModule {
  /** Sets the Android lock screen wallpaper from base64 PNG/JPEG data. Resolves with the wallpaper id. */
  setLockScreen(base64: string): Promise<number>;
  /** True when battery optimization is off for this app ("Unrestricted"). */
  isIgnoringBatteryOptimizations(): boolean;
}

// Optional so the JS bundle still loads where the native module isn't linked (e.g. a stale dev build).
export default requireOptionalNativeModule<LockScreenNativeModule>('LockScreen');
