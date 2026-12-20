import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { cancelAnimation, Easing, makeMutable, withTiming } from 'react-native-reanimated';
import Ear from '../../modules/voice-ear';
import { fetchVoice, voiceOnPhone } from './voice-files';

/** One player for the whole app: starting a voice message stops the other one. Only for builds with sound (lib/voice). */
type State = { id: string | null; playing: boolean; loading: boolean; dragging: boolean; rate: number };
const RATES = [1, 1.5, 2];
/** After a tap, how long the player gets before its own reports count again. */
const SURE_MS = 500;

let state: State = { id: null, playing: false, loading: false, dragging: false, rate: 1 };
let player: AudioPlayer | null = null;
let length = 1;
/** What you last asked for. The player only follows a moment later, and its reports can be older than your tap. */
let wanted = false;
let askedAt = 0;
/** Goes up with every message that starts, so one that was still on its way knows it's too late. */
let turn = 0;
/** Your finger is on the wave: whether to play on after, or null. */
let held: { resume: boolean } | null = null;
let seeking = 0;
/** What to play when one ends, if anything. Set by the screen that's open. */
let after: ((id: string) => Voice | null) | null = null;
const listeners = new Set<() => void>();
/** How far the current one is, 0 to 1, moving smoothly between the player's reports. */
export const progress = makeMutable(0);
/** Whose `progress` it is, known on the UI thread: a bubble that just ended keeps its own last place while it fades. */
export const owner = makeMutable('');
/** The next one is in the player, but what it reports can still be about the last one. */
let arriving = false;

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
/** Only which one it is, for a screen that shouldn't be drawn again with every pause. */
export const usePlayerId = () => useSyncExternalStore(subscribe, () => state.id);

/** From where it is now to the end, as fast as it plays. */
function glide(from: number) {
  cancelAnimation(progress);
  progress.set(from);
  if (state.playing) progress.set(withTiming(1, { duration: ((1 - from) * length * 1000) / state.rate, easing: Easing.linear }));
}

/** Puts it at a place, standing still. */
function place(id: string | null, at: number) {
  arriving = false;
  cancelAnimation(progress);
  // First, so nobody follows it there who shouldn't.
  owner.set(id ?? '');
  progress.set(at);
}

/** Further off than this, it didn't drift: it was moved. In seconds. */
const MOVED = 0.35;
/**
 * The player said where it really is. From where the wave is now, it goes just as fast as it takes to end together.
 * Jumping there with every report made it shake, most of all at the start and in short ones.
 */
function follow(at: number, sounding: boolean) {
  const off = Math.abs(progress.get() - at) * length > MOVED;
  if (!state.playing) {
    if (off) glide(at);
    else cancelAnimation(progress);
    return;
  }
  // It was told to play, but there's no sound yet.
  if (!sounding) return;
  if (off) return glide(at);
  // Or the new movement counts from when the old one began, and runs ahead.
  cancelAnimation(progress);
  progress.set(withTiming(1, { duration: ((1 - at) * length * 1000) / state.rate, easing: Easing.linear }));
}

/** Lets go of the player. Its `remove()` only forgets it while the sound goes on, so it has to be paused and released. */
function silence() {
  const old = player;
  player = null;
  Ear?.stop();
  if (!old) return;
  old.pause();
  old.release();
}

export function stopVoice() {
  turn++;
  wanted = false;
  held = null;
  silence();
  place(null, 0);
  set({ id: null, playing: false, loading: false, dragging: false });
}

/** Plays or pauses the current one. What you see changes right away. */
async function go(on: boolean, next = false) {
  wanted = on;
  askedAt = Date.now();
  const p = player;
  if (!on) {
    p?.pause();
    Ear?.stop();
    set({ playing: false });
    return glide(progress.get());
  }
  set({ playing: true });
  if (!p) return;
  // Every time: the little sound on sending leaves it on "quiet on a silent phone". But not between two voice
  // messages: it also turns on the speaker, while you may be listening at your ear.
  if (!next) await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, interruptionMode: 'doNotMix' });
  // You paused it, or another one started meanwhile.
  if (player !== p || !wanted || held) return;
  p.play();
  Ear?.start(p);
  // Android can say no, like during a call.
  const mine = turn;
  setTimeout(() => {
    if (mine === turn && player === p && wanted && !held && !p.playing && !p.isBuffering) void go(false);
  }, SURE_MS);
}

/** You left: the chat, the app, or the phone was locked. It stays where it was until you press play. */
export function pauseVoice() {
  if (state.loading) return stopVoice();
  if (!state.id) return;
  // Even if it's quiet already: when Android did that, it would also play on by itself later.
  held = null;
  set({ dragging: false });
  void go(false);
}
// Also keeps `expo-audio` from playing on by itself when you come back.
AppState.addEventListener('change', (now) => {
  if (now === 'background') pauseVoice();
});

export type Voice = { id: string; ms: number; localUri?: string };

/** Which one comes after the one that ends. Returns how to undo it. */
export function playAfter(find: (id: string) => Voice | null) {
  after = find;
  return () => {
    if (after === find) after = null;
  };
}

function ended() {
  // Not if you paused it right at the end.
  const next = wanted && state.id ? after?.(state.id) : null;
  if (!next) return stopVoice();
  // If it can't be fetched, it just ends here: you didn't ask for that one.
  start(next, 0, true).catch(() => {});
}

/** `next`: it follows another one, in the same player, so at your ear it stays there. */
async function start({ id, ms, localUri }: Voice, from: number, next = false) {
  const same = next ? player : null;
  if (same) turn++;
  else stopVoice();
  const mine = turn;
  length = Math.max(0.1, ms / 1000);
  place(id, from);
  const here = voiceOnPhone(id) ?? localUri;
  wanted = true;
  // Until it's told to play, its reports only say that it isn't yet.
  askedAt = Infinity;
  set({ id, loading: !here, playing: !!here });
  try {
    const uri = here ?? (await fetchVoice(id));
    if (mine !== turn) return;
    if (same) {
      arriving = true;
      same.replace(uri);
      set({ loading: false });
      if (wanted && !held) await go(true, true);
      else same.pause();
      return;
    }
    const p = createAudioPlayer(uri, { updateInterval: 200 });
    player = p;
    p.addListener('playbackStatusUpdate', (now) => {
      // While the next one is fetched, it's still about the last one.
      if (player !== p || state.loading || (arriving && !now.playing)) return;
      arriving = false;
      if (now.duration) length = now.duration;
      if (held) return;
      if (now.didJustFinish) return ended();
      // It stopped or went on by itself: a call, or the app was away.
      if (now.playing !== state.playing && Date.now() - askedAt > SURE_MS) {
        wanted = now.playing;
        if (wanted) Ear?.start(p);
        else Ear?.stop();
        set({ playing: wanted });
      }
      if (!seeking) follow(Math.min(1, now.currentTime / length), now.playing && !now.isBuffering);
    });
    if (from) await p.seekTo(from * length);
    if (mine !== turn) return;
    if (state.rate !== 1) p.setPlaybackRate(state.rate);
    set({ loading: false });
    // Not if you paused it in the meantime.
    if (wanted && !held) await go(true);
  } catch (err) {
    if (mine !== turn) return;
    stopVoice();
    throw err;
  }
}

/** Plays it, pauses it, or goes on where it was. */
export async function toggleVoice(voice: Voice) {
  if (state.id !== voice.id) return start(voice, 0);
  // Still being fetched: never mind.
  if (state.loading) return stopVoice();
  await go(!wanted);
}

async function seek(to: number) {
  seeking++;
  glide(to);
  try {
    // Not the very end: that would count as finished.
    await player?.seekTo(Math.min(to * length, length - 0.05));
  } finally {
    seeking--;
  }
}

/** What you miss while the phone moves away from your ear, in seconds. On its way there, the native side goes back as much. */
const MOVING = 1;
Ear?.addListener('onAway', () => {
  pauseVoice();
  if (player) void seek(Math.max(0, progress.get() - MOVING / length));
});

/** A tap on the wave: from there, and playing if it wasn't this one. */
export async function jumpVoice(voice: Voice, to: number) {
  if (state.id !== voice.id || !player) return start(voice, to);
  await seek(to);
}

/** Your finger took the wave: quiet until it lets go. `progress` follows the finger by itself. */
export function grabVoice(voice: Voice, to: number) {
  if (state.id !== voice.id) {
    stopVoice();
    length = Math.max(0.1, voice.ms / 1000);
    place(voice.id, to);
    held = { resume: true };
    return set({ id: voice.id, playing: true, dragging: true });
  }
  held = { resume: wanted };
  // Not there yet: it starts anew when you let go.
  if (!player) turn++;
  player?.pause();
  cancelAnimation(progress);
  progress.set(to);
  // Looks as if it plays on, because it will.
  set({ loading: false, dragging: true });
}

export async function dropVoice(voice: Voice, to: number) {
  if (!held || state.id !== voice.id) return;
  const { resume } = held;
  held = null;
  set({ dragging: false });
  if (!player) return start(voice, to);
  await seek(to);
  if (resume && !held) await go(true);
}

export function nextRate() {
  const rate = RATES[(RATES.indexOf(state.rate) + 1) % RATES.length]!;
  set({ rate });
  player?.setPlaybackRate(rate);
  glide(progress.get());
}
