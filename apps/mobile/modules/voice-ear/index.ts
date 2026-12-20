import type { AudioPlayer } from 'expo-audio';
import { NativeModule, requireOptionalNativeModule } from 'expo';

/** `onAway`: you took the phone from your ear, so it paused. */
type Events = { onAway: () => void };

declare class VoiceEarNativeModule extends NativeModule<Events> {
  /** While this one plays: at your ear it goes to the earpiece with the screen off. Taking it away pauses it. */
  start(player: AudioPlayer): void;
  stop(): void;
}

// Optional: builds from before it exists get this code too, over the air. There it's always the speaker.
export default requireOptionalNativeModule<VoiceEarNativeModule>('VoiceEar');
