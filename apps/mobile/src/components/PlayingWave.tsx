import { BlurStyle, Canvas, createPicture, Picture, Skia, type SkCanvas } from '@shopify/react-native-skia';
import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  Easing,
  useAnimatedReaction,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withTiming,
  type SharedValue,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { HEART, rand, stamp } from '../lib/hearts';

export const DOT = 3.2;
export const GAP = 2.3;
export const WAVE_HEIGHT = 30;
export const tall = (level: number) => {
  'worklet';
  return DOT + (WAVE_HEIGHT - 6 - DOT) * level;
};
/** Room around the dots for the hearts. */
const ROOM = 30;
const ROSE = [232, 69, 107];

/** How loud it is right there, with the little life a voice has, because one dot can stand for seconds. */
export const voiceAt = (wave: number[], progress: number, t: number) => {
  'worklet';
  const at = Math.max(0, Math.min(wave.length - 1, progress * wave.length - 0.5));
  const i = Math.floor(at);
  const level = (wave[i]! + ((wave[i + 1] ?? wave[i]!) - wave[i]!) * (at - i)) / 100;
  return level * (0.72 + 0.28 * Math.sin(t * 7.3) * Math.sin(t * 4.1 + 1));
};

/**
 * Over the still dots of the voice message that's playing: they fill bit by bit and rise like a wave where the voice is,
 * with a soft glow, and hearts float up from there. The rest keeps still. `life`: 0 paused, 1 playing. `grip`: 1 while your finger drags
 * along it, which only makes the dots there a tiny bit bigger.
 */
function draw(canvas: SkCanvas, wave: number[], progress: number, t: number, life: number, grip: number, off: number[]) {
  'worklet';
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  const step = DOT + GAP;
  const middle = ROOM + WAVE_HEIGHT / 2;
  const at = progress * wave.length;
  const loud = voiceAt(wave, progress, t);
  const x = ROOM + Math.min(at * step, wave.length * step - GAP);
  if (life > 0.02) {
    const glow = Skia.Paint();
    glow.setColor(Skia.Color('#F2708D'));
    glow.setAlphaf(life * (0.16 + 0.3 * loud));
    glow.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 8, true));
    canvas.drawOval(Skia.XYWHRect(x - 13, middle - 13, 26, 26), glow);
  }
  for (let i = 0; i < wave.length; i++) {
    const near = Math.exp(-((i + 0.5 - at) ** 2) / 9) * life;
    const k = Math.max(0, Math.min(1, at - i));
    if (k === 0 && near < 0.02) continue;
    const h = tall(wave[i]! / 100) + near * (4 + 9 * loud + 2 * Math.sin(t * 6 - i * 0.9) + 4 * grip);
    const w = DOT * (1 + (0.3 + 0.2 * grip) * near);
    const full = Math.max(k, 0.7 * near);
    const [r, g, b] = off.map((v, n) => Math.round(v + (ROSE[n]! - v) * full));
    paint.setColor(Skia.Color(`rgb(${r}, ${g}, ${b})`));
    canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(ROOM + i * step + (DOT - w) / 2, middle - h / 2, w, h), w / 2, w / 2), paint);
  }
  if (life < 0.02) return;
  for (let n = 0; n < 5; n++) {
    const round = t / 1.9 + n / 5;
    const k = round - Math.floor(round);
    // They come one after another: none is halfway up when it starts.
    if (round - k < n / 5) continue;
    const id = Math.floor(round) * 5 + n;
    paint.setColor(Skia.Color(id % 3 ? '#E8456B' : '#F2708D'));
    paint.setAlphaf(0.95 * life * Math.min(1, k * 6) * Math.min(1, (1 - k) * 1.7));
    const size = (6 + 4.5 * rand(id + 0.5)) * Math.min(1, 0.4 + k * 4);
    stamp(
      canvas,
      HEART,
      paint,
      x + 16 * (rand(id) - 0.5) - 7 * k + 4 * Math.sin(k * 5 + id),
      middle - 12 - 28 * k,
      size,
      18 * Math.sin(k * 4 + id),
    );
  }
}

/** Where the player is, and whose voice message that's about. */
export type Place = { id: string; progress: SharedValue<number>; owner: SharedValue<string> };

/** How far this one is. When the player lets go of it, it stays where it was. */
export function useOwnProgress({ id, progress, owner }: Place) {
  const at = useSharedValue(0);
  useAnimatedReaction(
    () => (owner.get() === id ? progress.get() : null),
    (now) => {
      if (now !== null) at.set(now);
    },
  );
  return at;
}

type Props = { wave: number[]; place: Place; current: boolean; playing: boolean; grip: SharedValue<number>; off: number[] };

/** Stays a moment after it ended, to fade out where it was. */
export function PlayingWave(props: Props) {
  const [shown, setShown] = useState(props.current);
  if (props.current && !shown) setShown(true);
  return shown || props.current ? <Wave {...props} onGone={() => setShown(false)} /> : null;
}

function Wave({ wave, place, current, playing, grip, off, onGone }: Props & { onGone: () => void }) {
  const progress = useOwnProgress(place);
  const there = useSharedValue(1);
  const t = useSharedValue(0);
  const life = useSharedValue(0);
  const clock = useFrameCallback((frame) => {
    'worklet';
    t.set(t.get() + Math.min(frame.timeSincePreviousFrame ?? 16, 50) / 1000);
  }, false);
  useEffect(() => {
    if (!current) {
      // The hearts float on while everything fades. The last report can be a little before the end.
      if (progress.get() > 0.9) progress.set(withTiming(1, { duration: 120 }));
      there.set(
        withTiming(0, { duration: 420, easing: Easing.inOut(Easing.quad) }, (done) => {
          if (done) scheduleOnRN(onGone);
        }),
      );
      return;
    }
    there.set(withTiming(1, { duration: 120 }));
    clock.setActive(playing);
    life.set(withTiming(playing ? 1 : 0, { duration: playing ? 260 : 200, easing: Easing.out(Easing.quad) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it starts, stops or ends
  }, [current, playing]);
  const fade = useAnimatedStyle(() => ({ opacity: there.get() }));
  const picture = useDerivedValue(() => {
    const now = progress.get();
    const time = t.get();
    const alive = life.get();
    const held = grip.get();
    return createPicture((canvas) => {
      'worklet';
      draw(canvas, wave, now, time, alive, held, off);
    });
  });
  return (
    <Animated.View style={[s.spot, fade]} pointerEvents="none">
      <Canvas style={StyleSheet.absoluteFill}>
        <Picture picture={picture} />
      </Canvas>
    </Animated.View>
  );
}

const s = StyleSheet.create({ spot: { position: 'absolute', left: -ROOM, right: -ROOM, top: -ROOM, bottom: -ROOM } });

/** Behind the play button: a soft ring that breathes with the voice. */
export function VoiceHalo({ wave, place }: { wave: number[]; place: Place }) {
  const progress = useOwnProgress(place);
  const t = useSharedValue(0);
  useFrameCallback((frame) => {
    'worklet';
    t.set(t.get() + Math.min(frame.timeSincePreviousFrame ?? 16, 50) / 1000);
  });
  const style = useAnimatedStyle(() => ({ transform: [{ scale: 1.06 + 0.36 * voiceAt(wave, progress.get(), t.get()) }] }));
  return (
    <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(220)} style={h.spot} pointerEvents="none">
      <Animated.View style={[h.halo, style]} />
    </Animated.View>
  );
}

const h = StyleSheet.create({
  spot: { position: 'absolute' },
  halo: { width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(232,69,107,0.26)' },
});
