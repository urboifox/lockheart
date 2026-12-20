import { VOICE_DOTS } from '@lockheart/shared';
import { requireOptionalNativeModule } from 'expo';

/**
 * Whether this build can record and play sound. Builds from before voice messages get this code too, over the air, and
 * crash if `expo-audio` is even imported there. So whatever imports it is only `require`d behind this.
 */
export const canVoice = !!requireOptionalNativeModule('ExpoAudio');

/** What the microphone measures (decibels, 0 is the loudest) as 0 to 1, so that talking normally fills most of it. */
export function loudness(db: number | undefined): number {
  const k = Math.max(0, Math.min(1, ((db ?? -160) + 48) / 42));
  return k ** 1.5;
}

/** All levels of a recording as the few dots its bubble has. The loudest one always reaches the top. */
export function shrinkWave(levels: number[]): number[] {
  const dots = Array.from({ length: VOICE_DOTS }, (_, i) => {
    if (levels.length < VOICE_DOTS * 2) {
      // Only a moment long: go from one level to the next instead of repeating them.
      const at = (i * (levels.length - 1)) / (VOICE_DOTS - 1);
      const before = levels[Math.floor(at)] ?? 0;
      return before + ((levels[Math.ceil(at)] ?? before) - before) * (at % 1);
    }
    const from = Math.floor((i * levels.length) / VOICE_DOTS);
    const part = levels.slice(from, Math.max(from + 1, Math.floor(((i + 1) * levels.length) / VOICE_DOTS)));
    return part.length ? (Math.max(...part) + part.reduce((a, b) => a + b, 0) / part.length) / 2 : 0;
  });
  const top = Math.max(0.15, ...dots);
  return dots.map((d) => Math.round((100 * d) / top));
}

/** 72500 is "1:12". */
export const voiceTime = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
