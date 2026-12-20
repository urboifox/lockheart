import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { voicePlaying } from './voice-player';

let bubble: AudioPlayer | null = null;

/**
 * A little bubble when your message goes up. Only for builds with sound (lib/voice). Your music goes on, and a phone on
 * silent stays silent. While a voice message plays there's none: the two share how sound behaves.
 */
export async function playSent() {
  if (voicePlaying()) return;
  try {
    await setAudioModeAsync({ playsInSilentMode: false, allowsRecording: false, interruptionMode: 'mixWithOthers' });
    bubble ??= createAudioPlayer(require('../../assets/sounds/sent.wav'));
    // At its end it still counts as playing: going back to the start would play it, also on a silent phone.
    bubble.pause();
    await bubble.seekTo(0);
    bubble.play();
  } catch {
    // Only a sound.
  }
}
