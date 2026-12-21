import { NativeModule, requireOptionalNativeModule } from 'expo';

declare class ReceiptNativeModule extends NativeModule {
  /** Where to report that a message's notification reached this phone, also with the app closed. */
  setServer(url: string): void;
}

// Optional: builds from before it exists get this code too, over the air. There the silent push does it, as before.
export default requireOptionalNativeModule<ReceiptNativeModule>('Receipt');
