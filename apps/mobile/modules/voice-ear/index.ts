import type { AudioPlayer } from 'expo-audio';
import { NativeModule, requireOptionalNativeModule } from 'expo';

declare class VoiceEarNativeModule extends NativeModule {
  /** While this one plays: at your ear it goes to the earpiece with the screen off, away from it back to the speaker. */
  start(player: AudioPlayer): void;
  stop(): void;
}

// Optional: builds from before it exists get this code too, over the air. There it's always the speaker.
export default requireOptionalNativeModule<VoiceEarNativeModule>('VoiceEar');
