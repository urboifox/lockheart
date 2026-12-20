import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { useSyncExternalStore } from 'react';
import { cancelAnimation, Easing, makeMutable, withTiming } from 'react-native-reanimated';
import { fetchVoice, voiceOnPhone } from './voice-files';

/** One player for the whole app: starting a voice message stops the other one. Only for builds with sound (lib/voice). */
type State = { id: string | null; playing: boolean; loading: boolean; rate: number };
const RATES = [1, 1.5, 2];

let state: State = { id: null, playing: false, loading: false, rate: 1 };
let player: AudioPlayer | null = null;
let length = 1;
let onEnd: (() => void) | null = null;
const listeners = new Set<() => void>();
/** How far the current one is, 0 to 1, moving smoothly between the player's reports. */
export const progress = makeMutable(0);

function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const voicePlaying = () => state.playing || state.loading;
export const usePlayer = () => useSyncExternalStore(subscribe, () => state);

/** From where it is now to the end, as fast as it plays. */
function glide(from: number) {
  cancelAnimation(progress);
  progress.set(from);
  if (state.playing) progress.set(withTiming(1, { duration: ((1 - from) * length * 1000) / state.rate, easing: Easing.linear }));
}

export function stopVoice() {
  player?.remove();
  player = null;
  cancelAnimation(progress);
  progress.set(0);
  set({ id: null, playing: false, loading: false });
}

type Voice = { id: string; ms: number; localUri?: string; from?: number; done?: () => void };

/** Plays it, pauses it, or goes on where it was. */
export async function toggleVoice({ id, ms, localUri, from = 0, done }: Voice) {
  if (state.id === id && player) {
    if (state.playing) player.pause();
    else player.play();
    return;
  }
  stopVoice();
  length = Math.max(0.1, ms / 1000);
  onEnd = done ?? null;
  const here = voiceOnPhone(id) ?? localUri;
  set({ id, loading: !here });
  try {
    const uri = here ?? (await fetchVoice(id));
    // Another one was started while this one came in.
    if (state.id !== id) return;
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, interruptionMode: 'doNotMix' });
    const p = createAudioPlayer(uri, { updateInterval: 200 });
    player = p;
    p.addListener('playbackStatusUpdate', (now) => {
      if (player !== p) return;
      if (now.didJustFinish) {
        const then = onEnd;
        stopVoice();
        return then?.();
      }
      if (now.duration) length = now.duration;
      if (now.playing !== state.playing) set({ playing: now.playing, loading: false });
      glide(Math.min(1, now.currentTime / length));
    });
    if (from) await p.seekTo(from * length);
    if (state.rate !== 1) p.setPlaybackRate(state.rate);
    p.play();
  } catch (err) {
    stopVoice();
    throw err;
  }
}

/** Jumps to a place in the current one, 0 to 1. */
export function seekVoice(to: number) {
  glide(to);
  void player?.seekTo(to * length);
}

export function nextRate() {
  const rate = RATES[(RATES.indexOf(state.rate) + 1) % RATES.length]!;
  set({ rate });
  player?.setPlaybackRate(rate);
  glide(progress.get());
}
