import { Canvas, createPicture, Picture, Skia, TileMode, type SkCanvas, type SkPaint } from '@shopify/react-native-skia';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import { DROP, HEART, rand, stamp } from '../lib/hearts';
import { KISS_AT, SECONDS, type Magic } from '../lib/magic';
import type { Show } from '../lib/use-magic';

const PINKS = ['#FFFFFF', '#FFE9EE', '#FFF6F8', '#FFDCE4'];
const CONFETTI = ['#E8456B', '#F7A9BA', '#FFC94D', '#8FD3C1', '#9DB7F5', '#C9A6F2'];

const clamp = (v: number) => {
  'worklet';
  return Math.max(0, Math.min(1, v));
};
const smooth = (v: number) => {
  'worklet';
  const k = clamp(v);
  return k * k * (3 - 2 * k);
};

/** A color on the way from one to another, as red, green, blue. */
const between = (a: number[], b: number[], k: number) => {
  'worklet';
  const [r, g, bl] = a.map((v, i) => Math.round(v + (b[i]! - v) * k));
  return Skia.Color(`rgb(${r}, ${g}, ${bl})`);
};

/**
 * New liquid from a side the chat's own doesn't come from. Wavy edge, filling the screen up to `level` (0 to 1) from one side.
 * `bulge`: how much more it comes in at the middle than at the ends.
 */
function pour(
  canvas: SkCanvas,
  paint: SkPaint,
  from: 'top' | 'left' | 'right',
  level: number,
  w: number,
  h: number,
  t: number,
  shift: number,
  bulge = 0,
) {
  'worklet';
  if (level <= 0) return;
  const upright = from === 'left' || from === 'right';
  const along = upright ? h : w;
  const across = upright ? w : h;
  const wave = 13 * Math.min(1, level * 6);
  const point = (p: number, d: number) => {
    'worklet';
    const x = from === 'left' ? d : from === 'right' ? w - d : p;
    const y = from === 'top' ? d : p;
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  };
  let path = `M${point(-5, -30)}`;
  for (let i = 0; i <= 30; i++) {
    const p = (along * i) / 30;
    const k = p / (upright ? 78 : 92);
    const d =
      across * level * (1 - bulge + bulge * Math.sin((i / 30) * Math.PI)) +
      wave * Math.sin(k + t * 1.1 + shift) +
      wave * 0.5 * Math.sin(k * 1.9 - t * 1.5 + shift * 2);
    path += `L${point(i === 0 ? -5 : i === 30 ? along + 5 : p, d)}`;
  }
  path += `L${point(along + 5, -30)}Z`;
  const shape = Skia.Path.MakeFromSVGString(path);
  if (shape) canvas.drawPath(shape, paint);
}

/** Draws one moment of an effect: `t` seconds in, of `end`. */
function draw(canvas: SkCanvas, magic: Magic, t: number, end: number, w: number, h: number) {
  'worklet';
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  const fill = (color: string, alpha: number) => {
    paint.setColor(Skia.Color(color));
    paint.setAlphaf(alpha);
    return paint;
  };
  if (magic === 'love') {
    // Soft hearts drift up through the liquid, as slow as the ones always in it, and fade at the top.
    for (let i = 0; i < 54; i++) {
      const s = t - 0.4 - 4.6 * rand(i);
      if (s <= 0) continue;
      const near = rand(i + 0.3) * rand(i + 4.4);
      const size = 13 + 30 * near;
      // Closer ones are bigger, a little quicker and clearer.
      const y = h * (1.04 - s * (0.12 + 0.03 * rand(i + 9) + 0.05 * near));
      if (y < -40) continue;
      const x = w * (0.04 + 0.92 * rand(i + 31)) + 12 * Math.sin(s * 0.55 + i * 1.7);
      const seen = smooth(s / 1.6) * smooth((y + 30) / (h * 0.22)) * smooth((end - t) / 2);
      stamp(canvas, HEART, fill(PINKS[i % PINKS.length]!, (0.42 + 0.4 * near) * seen), x, y, size, 9 * Math.sin(s * 0.5 + i));
    }
  } else if (magic === 'miss') {
    // Two waves lean towards each other, never quite touching.
    const reach = smooth(t / 3.2) * smooth((end - t) / 1.9) * (1 + 0.03 * Math.sin(t * 2.2));
    pour(canvas, fill('#FBC6D1', 0.75 * clamp(reach * 4)), 'left', 0.4 * reach, w, h, t, 0, 0.75);
    pour(canvas, fill('#C9B6EE', 0.6 * clamp(reach * 4)), 'right', 0.4 * reach, w, h, t, 1.4, 0.75);
    pour(canvas, fill('#F48DA4', 0.8 * clamp(reach * 4)), 'left', 0.3 * reach, w, h, t, 2.1, 0.75);
    pour(canvas, fill('#AE97E0', 0.65 * clamp(reach * 4)), 'right', 0.3 * reach, w, h, t, 3.3, 0.75);
  } else if (magic === 'kiss') {
    // Every kiss ripples the liquid and lets go of a few little hearts, each time from another spot.
    KISS_AT.forEach((at, n) => {
      const s = t - at;
      if (s <= 0) return;
      for (let i = 0; i < 11; i++) {
        const id = n * 11 + i;
        const age = s - 0.06 * i;
        const life = 2.3 + 0.5 * rand(id + 5);
        if (age <= 0 || age > life) continue;
        const out = 1 - Math.exp(-1.6 * age);
        const x = w * [0.66, 0.4, 0.6][n]! + (rand(id) - 0.5) * w * 0.62 * out + 6 * Math.sin(age * 1.6 + id);
        const y = h * [0.62, 0.5, 0.4][n]! + (rand(id + 40) - 0.6) * 70 * out - (22 + 34 * rand(id + 8)) * age;
        const size = (14 + 18 * rand(id + 3)) * smooth(age / 0.5);
        const seen = smooth(age / 0.3) * smooth((life - age) / 1.5);
        stamp(canvas, HEART, fill(id % 3 ? '#FFFFFF' : '#F2708D', 0.85 * seen), x, y, size, 12 * Math.sin(age * 1.2 + id));
      }
    });
  } else if (magic === 'hug') {
    // Two sides come close, hold for a moment, then flow into each other and melt into the chat's own liquid.
    const close = smooth(t / 1.5) * (1 + 0.05 * Math.sin(t * 3.6) * smooth((2.4 - t) / 0.6));
    const merge = smooth((t - 1.9) / 1.7);
    const melt = 1 - smooth((t - 3.5) / 2.2);
    // One paint for both sides: pink flows into purple where they meet, wider and wider, until they're one color.
    const bulge = 0.55 * (1 - merge);
    const blend = smooth((t - 1.9) / 2.6);
    const hold = (pink: number[], purple: number[], level: number, shift: number) => {
      const soft = 0.04 + 0.46 * merge;
      const ends = [between(pink, purple, 0.5 * blend), between(purple, pink, 0.5 * blend)];
      const both = fill('#FFFFFF', 1);
      both.setShader(
        Skia.Shader.MakeLinearGradient(
          { x: 0, y: 0 },
          { x: w, y: 0 },
          [ends[0]!, ends[0]!, ends[1]!, ends[1]!],
          [0, 0.5 - soft, 0.5 + soft, 1],
          TileMode.Clamp,
        ),
      );
      const layer = Skia.Paint();
      layer.setAlphaf(0.85 * clamp(close * 4) * melt);
      canvas.saveLayer(layer);
      pour(canvas, both, 'left', level, w, h, t * 1.4, shift, bulge);
      pour(canvas, both, 'right', level, w, h, t * 1.4, shift + 1, bulge);
      canvas.restore();
    };
    hold([251, 198, 209], [201, 182, 238], 0.37 * close + 0.25 * merge, 0);
    hold([244, 141, 164], [174, 151, 224], 0.28 * close + 0.32 * merge, 2);
  } else if (magic === 'sad') {
    // Tears pour in from above, into the liquid that turned blue, and run off.
    const down = smooth(t / 2.2) * smooth((end - t) / 2);
    pour(canvas, fill('#C9D3EE', 0.85 * clamp(down * 5)), 'top', 0.46 * down, w, h, t, 0);
    pour(canvas, fill('#B2C0E6', 0.8 * clamp(down * 5)), 'top', 0.34 * down, w, h, t, 1.7);
    pour(canvas, fill('#9DAEDC', 0.75 * clamp(down * 5)), 'top', 0.2 * down, w, h, t, 3.1);
    for (let i = 0; i < 26; i++) {
      const s = t - 0.8 - 2.4 * rand(i + 50);
      if (s <= 0) continue;
      const y = h * 0.22 + s * h * (0.2 + 0.08 * rand(i));
      const drop = 13 + 12 * rand(i + 3);
      const seen = smooth(s / 0.7) * smooth((h - y) / 140) * smooth((end - t) / 1.2);
      stamp(canvas, DROP, fill('#8A9FD6', 0.8 * seen), w * rand(i + 11) + 3 * Math.sin(s + i), y, drop);
    }
  } else if (magic === 'party') {
    // Confetti sinks slowly through the colored liquid.
    for (let i = 0; i < 70; i++) {
      const s = t - 0.4 - 2 * rand(i + 60);
      if (s <= 0) continue;
      const y = -20 + s * h * (0.17 + 0.09 * rand(i));
      const x = w * rand(i + 14) + 20 * Math.sin(s * 1.1 + i);
      const bit = fill(CONFETTI[i % CONFETTI.length]!, 0.95 * smooth((end - t) / 1.1));
      if (i % 5 === 0) {
        stamp(canvas, HEART, bit, x, y, 15, 25 * Math.sin(s * 1.4 + i));
        continue;
      }
      canvas.save();
      canvas.translate(x, y);
      canvas.rotate(i * 40 + 50 * Math.sin(s * 0.9 + i), 0, 0);
      canvas.scale(1, Math.cos(s * 2.4 + i));
      canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(-5.5, -3.8, 11, 7.6), 2, 2), bit);
      canvas.restore();
    }
  }
}

/** An effect that another one takes over from melts away this slowly, while the new one comes in. */
const MELT_MS = 1400;

/** What an effect adds around the chat's own liquid, behind the messages so you can still read. */
export function ChatMagic({ show }: { show: Show }) {
  const [last, setLast] = useState<Show>(show);
  const [melting, setMelting] = useState<NonNullable<Show>[]>([]);
  if (show !== last) {
    setLast(show);
    // At its own end there's nothing left to melt.
    if (show && last) setMelting((all) => [...all, last]);
  }
  const gone = useCallback((key: number) => setMelting((all) => all.filter((m) => m.key !== key)), []);
  return (show ? [...melting, show] : melting).map((m) => (
    <Effect key={m.key} id={m.key} magic={m.magic} melting={m !== show} onGone={gone} />
  ));
}

type EffectProps = { id: number; magic: Magic; melting: boolean; onGone: (id: number) => void };

function Effect({ id, magic, melting, onGone }: EffectProps) {
  const end = SECONDS[magic];
  const t = useSharedValue(0);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    t.set(withTiming(end, { duration: end * 1000, easing: Easing.linear }));
    return () => cancelAnimation(t);
  }, [t, end]);
  const seen = useSharedValue(1);
  useEffect(() => {
    if (!melting) return;
    seen.set(withTiming(0, { duration: MELT_MS, easing: Easing.inOut(Easing.quad) }));
    const timer = setTimeout(() => onGone(id), MELT_MS + 50);
    return () => clearTimeout(timer);
  }, [melting, seen, onGone, id]);
  const style = useAnimatedStyle(() => ({ opacity: seen.get() }));
  const picture = useDerivedValue(() => {
    const now = t.get();
    return createPicture((canvas) => {
      'worklet';
      if (size.width) draw(canvas, magic, now, end, size.width, size.height);
    });
  });
  // These are only the liquid.
  if (magic === 'night' || magic === 'morning' || magic === 'laugh') return null;
  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, style]}
      pointerEvents="none"
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
    >
      <Canvas style={StyleSheet.absoluteFill}>
        <Picture picture={picture} />
      </Canvas>
    </Animated.View>
  );
}
