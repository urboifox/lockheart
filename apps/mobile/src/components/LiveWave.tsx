import { Canvas, createPicture, Picture, Skia, type SkCanvas } from '@shopify/react-native-skia';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from 'react-native-reanimated';

/** A new level comes in this often. */
export const LEVEL_MS = 50;
const DOT = 4;
const STEP = 7.5;
const SOFT = [247, 178, 195];
const STRONG = [232, 69, 107];

/** The newest at the right, all of them sliding left without a stop between two levels. */
function draw(canvas: SkCanvas, levels: number[], since: number, t: number, w: number, h: number) {
  'worklet';
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  const slide = Math.min(1, since / LEVEL_MS);
  for (let i = 0; i * STEP < w + STEP; i++) {
    const level = levels[levels.length - 1 - i] ?? 0;
    const x = w - DOT - (i + slide - 1) * STEP;
    // The newest grows out of nothing, the oldest fade away.
    const born = i === 0 ? slide : 1;
    const seen = Math.max(0, Math.min(1, x / 36)) * born;
    if (seen <= 0) continue;
    const tall = DOT + (h - DOT) * level * born;
    const sway = (1 + 2.2 * level) * Math.sin(t * 5.2 - i * 0.55);
    const [r, g, b] = SOFT.map((v, n) => Math.round(v + (STRONG[n]! - v) * Math.min(1, level * 1.5)));
    paint.setColor(Skia.Color(`rgb(${r}, ${g}, ${b})`));
    paint.setAlphaf(seen);
    canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(x, (h - tall) / 2 + sway * 0.6, DOT, tall), DOT / 2, DOT / 2), paint);
  }
}

/** Your voice while you record. `levels`: 0 to 1, the newest last. */
export function LiveWave({ levels, moving }: { levels: SharedValue<number[]>; moving: boolean }) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const t = useSharedValue(0);
  const since = useSharedValue(0);
  const last = useSharedValue<number[]>([]);
  useFrameCallback((frame) => {
    'worklet';
    const passed = Math.min(frame.timeSincePreviousFrame ?? 16, 50);
    t.set(t.get() + passed / 1000);
    const now = levels.get();
    if (now !== last.get()) {
      last.set(now);
      since.set(0);
    } else if (moving) since.set(since.get() + passed);
    else since.set(LEVEL_MS);
  });
  const picture = useDerivedValue(() => {
    const now = levels.get();
    const passed = since.get();
    const time = t.get();
    return createPicture((canvas) => {
      'worklet';
      if (size.width) draw(canvas, now, passed, time, size.width, size.height);
    });
  });
  return (
    <View style={s.wave} onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        <Picture picture={picture} />
      </Canvas>
    </View>
  );
}

const s = StyleSheet.create({ wave: { flex: 1, height: 34 } });
