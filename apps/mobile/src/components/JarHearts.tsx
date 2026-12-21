import { Canvas, createPicture, Picture, Skia, PaintStyle, StrokeCap, StrokeJoin } from '@shopify/react-native-skia';
import { JAR_SHAKE_MS } from '@lockheart/shared';
import { useEffect, useMemo } from 'react';
import { SensorType, useAnimatedSensor, useDerivedValue, useFrameCallback, useSharedValue } from 'react-native-reanimated';
import Tilt from '../../modules/tilt';
import { HEART, rand, stamp } from '../lib/hearts';

const PINKS = ['#E8456B', '#F27A95', '#F7A9BA', '#C7304F', '#FF8FA8', '#FFC2CE'];
export const JAR = { width: 280, height: 370 };
const R = 14.5;
/** Inside of the glass. The floor has round corners. */
const BOX = { left: 18, right: 262, top: 62, bottom: 356, corner: 46 };

const glass = Skia.Path.MakeFromSVGString(
  'M62 44C62 58 14 66 14 104V312C14 342 32 360 62 360H218C248 360 266 342 266 312V104C266 66 218 58 218 44Z',
)!;

const MIDDLE = 140;
/** The top of the glass: above it they're out. */
const MOUTH = 44;
/** How far from the middle a heart may be at this height, on its way out: it gets narrower to the mouth. */
const room = (y: number) => {
  'worklet';
  const k = Math.max(0, Math.min(1, (y - MOUTH) / 170));
  return 60 + 47 * k * k * (3 - 2 * k);
};

/** One moment of flying out: together through the mouth, then each its own way, and down. */
const fly = (a: number[]) => {
  'worklet';
  for (let j = 0; j < a.length; j += 4) {
    const x = a[j]!;
    const y = a[j + 1]!;
    let vy = (y - a[j + 3]!) * 0.965 + 0.44;
    let vx = (x - a[j + 2]!) * 0.985;
    if (y > MOUTH && vy < 0) {
      vx = (x - MIDDLE) * (room(y + vy) / room(y) - 1);
      // Out: now it spreads, and slows down enough to stay on the screen.
      if (y + vy <= MOUTH) {
        vx = (x - MIDDLE) * 0.06 + (rand(j + 3) - 0.5) * 11;
        vy = -8 - 11 * rand(j + 6);
      }
    }
    a[j] = x + vx;
    a[j + 1] = y + vy;
    a[j + 2] = x;
    a[j + 3] = y;
  }
};

/** Every heart one step further: `gx`, `gy` how things fall, `kick` how hard it's shaken, `h` how long the step is in 60ths of a second. */
const roll = (a: number[], gx: number, gy: number, kick: number, time: number, h: number, rounds: number) => {
  'worklet';
  const n = a.length / 4;
  for (let i = 0; i < n; i++) {
    const j = i * 4;
    const x = a[j]!;
    const y = a[j + 1]!;
    // Shaking throws them around a bit, all differently.
    a[j] = x + (x - a[j + 2]!) * 0.965 + gx * h * h + kick * h * 1.5 * Math.sin(time * 34 + rand(i) * 2);
    a[j + 1] = y + (y - a[j + 3]!) * 0.965 + gy * h * h - kick * h * 1.9 * Math.max(0, Math.sin(time * 27 + rand(i + 4) * 7));
    a[j + 2] = x;
    a[j + 3] = y;
  }
  // Only neighbours from top to bottom are compared, so 100 hearts stay light.
  const order: number[] = [];
  for (let i = 0; i < n; i++) order.push(i);
  order.sort((p, q) => a[p * 4 + 1]! - a[q * 4 + 1]!);
  for (let round = 0; round < rounds; round++) {
    for (let p = 0; p < n; p++) {
      const i = order[p]! * 4;
      for (let q = p + 1; q < n; q++) {
        const k = order[q]! * 4;
        const dy = a[k + 1]! - a[i + 1]!;
        if (dy > 2 * R + 6) break;
        const dx = a[k]! - a[i]!;
        const d2 = dx * dx + dy * dy;
        if (d2 >= 4 * R * R) continue;
        const d = Math.sqrt(d2) || 0.01;
        const push = ((2 * R - d) / d) * 0.5;
        a[i] = a[i]! - dx * push;
        a[i + 1] = a[i + 1]! - dy * push;
        a[k] = a[k]! + dx * push;
        a[k + 1] = a[k + 1]! + dy * push;
      }
    }
    for (let i = 0; i < n; i++) {
      const j = i * 4;
      let x = Math.max(BOX.left + R, Math.min(BOX.right - R, a[j]!));
      let y = Math.max(BOX.top + R, Math.min(BOX.bottom - R, a[j + 1]!));
      const cx = x < BOX.left + BOX.corner ? BOX.left + BOX.corner : x > BOX.right - BOX.corner ? BOX.right - BOX.corner : x;
      const cy = y > BOX.bottom - BOX.corner ? BOX.bottom - BOX.corner : y < BOX.top + BOX.corner ? BOX.top + BOX.corner : y;
      const d = Math.hypot(x - cx, y - cy);
      const most = BOX.corner - R;
      if (cx !== x && cy !== y && d > most) {
        x = cx + ((x - cx) / d) * most;
        y = cy + ((y - cy) / d) * most;
      }
      a[j] = x;
      a[j + 1] = y;
    }
  }
};

/** Lying still: after this many frames in which none moved further than this, nothing is worked out or drawn anymore. */
const CALM_FRAMES = 30;
const CALM_MOVE = 1;
/** Tilting it this much (in m/s²) wakes them up. */
const WAKE = 0.4;

const moved = (before: number[], a: number[]) => {
  'worklet';
  if (before.length !== a.length) return true;
  for (let j = 0; j < a.length; j += 4) if (Math.hypot(a[j]! - before[j]!, a[j + 1]! - before[j + 1]!) > CALM_MOVE) return true;
  return false;
};

/**
 * A glass jar of hearts that roll when you tilt the phone. `open`: the lid flies off and they jump out.
 * `shake`: a little while one of you waits, or harder and harder until it pops.
 */
export function JarHearts({ count, open, shake = 'no' }: { count: number; open: boolean; shake?: 'no' | 'little' | 'harder' }) {
  const gravity = useAnimatedSensor(SensorType.GRAVITY, { interval: 32 });
  // Phones without a gyroscope have no gravity sensor, and it stays at zero. There the accelerometer says it.
  const tilt = useSharedValue({ x: 0, y: 0 });
  useEffect(() => {
    let listening: { remove: () => void } | undefined;
    const timer = setTimeout(() => {
      const { x, y, z } = gravity.sensor.get();
      if (x === 0 && y === 0 && z === 0) listening = Tilt?.addListener('onTilt', (pull) => tilt.set(pull));
    }, 400);
    return () => {
      clearTimeout(timer);
      listening?.remove();
    };
  }, [gravity, tilt]);
  // x, y and the place a moment before (its speed), four numbers per heart.
  const start = useMemo(() => {
    const a: number[] = [];
    for (let i = 0; i < count; i++) {
      const x = BOX.left + 40 + (BOX.right - BOX.left - 80) * rand(i + 1);
      // Already near where they'll lie, so they only settle a little instead of raining for seconds.
      const y = BOX.bottom - 20 - (i / 9) * 25 - 30 * rand(i + 5);
      a.push(x, y, x, y);
    }
    return a;
  }, [count]);
  const body = useSharedValue<number[]>(start);
  const popped = useSharedValue(0);
  // How hard it shakes, 0 to 1, and how the jar stands because of it.
  const force = useSharedValue(0);
  const clock = useSharedValue(0);
  /** Where they were a moment ago, and how it was held when they came to rest. */
  const calm = useSharedValue<{ frames: number; rest: boolean; from: number[]; x: number; y: number }>({
    frames: 0,
    rest: false,
    from: [],
    x: 0,
    y: 0,
  });

  const loop = useFrameCallback((frame) => {
    'worklet';
    const dt = Math.min(frame.timeSincePreviousFrame ?? 16, 32) / 16;
    if (open) popped.set(popped.get() + dt / 60);
    // All gone: nothing left to move.
    if (open && popped.get() > 2) return;
    const own = gravity.sensor.get();
    const g = own.x === 0 && own.y === 0 ? tilt.get() : own;
    // At rest until you tilt it. Nothing may be set before this, or it's drawn again.
    const c = calm.get();
    const still = !open && shake === 'no' && force.get() === 0;
    if (still && c.rest && Math.hypot(g.x - c.x, g.y - c.y) < WAKE) return;
    const a = body.get().slice();
    clock.set(clock.get() + dt / 60);
    const now = force.get();
    if (open || shake === 'no') force.set(Math.max(0, now - dt * 0.06));
    else if (shake === 'little') force.set(now + (0.16 - now) * Math.min(1, dt * 0.05));
    else force.set(Math.min(1, now + (dt * 16) / JAR_SHAKE_MS));
    if (open) {
      for (let step = Math.max(1, Math.round(dt)); step > 0; step--) fly(a);
      body.set(a);
      return;
    }
    // Reanimated reports where the pull goes: held upright, y is about -9.8.
    // Lying flat there's hardly any pull to a side; keep a little downwards so they never float.
    const gx = g.x * 0.045;
    const gy = (g.x === 0 && g.y === 0 ? 9.8 : Math.abs(g.y) < 1.5 && Math.abs(g.x) < 1.5 ? 1.5 : -g.y) * 0.045;
    // Slow phones take two small steps for one: in a big one the hearts of a full jar throw each other around.
    const steps = dt > 1.3 ? 2 : 1;
    for (let k = 0; k < steps; k++) roll(a, gx, gy, now * now, clock.get(), dt / steps, steps === 2 ? 2 : 3);
    if (!still || c.rest) calm.set({ frames: 0, rest: false, from: a, x: 0, y: 0 });
    else if (c.frames < CALM_FRAMES) calm.set({ ...c, frames: c.frames + 1 });
    else calm.set({ frames: 0, rest: !moved(c.from, a), from: a, x: g.x, y: g.y });
    body.set(a);
  }, true);
  useEffect(() => () => loop.setActive(false), [loop]);

  // Everything gets a push up and out when it opens.
  useEffect(() => {
    if (!open) return;
    body.modify((a) => {
      'worklet';
      for (let i = 0; i < a.length / 4; i++) {
        // Further down needs a harder push to make it out.
        a[i * 4 + 2] = a[i * 4]!;
        a[i * 4 + 3] = a[i * 4 + 1]! + 23 + 0.04 * (a[i * 4 + 1]! - MOUTH) + 10 * rand(i + 9);
      }
      return a;
    });
  }, [open, body]);

  const picture = useDerivedValue(() => {
    const a = body.get();
    const out = popped.get();
    const f = force.get();
    const time = clock.get();
    // Waiting it wiggles now and then, like it wants to open.
    const now = f > 0.2 ? 1 : Math.max(0, Math.sin(time * 2.6));
    return createPicture((canvas) => {
      'worklet';
      const paint = Skia.Paint();
      paint.setAntiAlias(true);
      paint.setColor(Skia.Color('#FFFFFF'));
      paint.setAlphaf(0.62);
      canvas.translate(PAD.x + 5 * f * f * Math.sin(time * 61), PAD.y);
      canvas.rotate(f * now * (f > 0.2 ? 5 : 9) * Math.sin(time * (22 + 16 * f)), MIDDLE, 360);
      canvas.drawPath(glass, paint);
      for (let i = 0; i < a.length / 4; i++) {
        paint.setColor(Skia.Color(PINKS[i % PINKS.length]!));
        paint.setAlphaf(Math.max(0, 1 - Math.max(0, out - 0.9) * 1.6));
        stamp(canvas, HEART, paint, a[i * 4]!, a[i * 4 + 1]!, 2 * R + 2, (rand(i + 2) - 0.5) * 70 + a[i * 4]! * 1.5);
      }
      paint.setStyle(PaintStyle.Stroke);
      paint.setStrokeCap(StrokeCap.Round);
      paint.setStrokeJoin(StrokeJoin.Round);
      paint.setStrokeWidth(5);
      paint.setColor(Skia.Color('#F2B5C3'));
      canvas.drawPath(glass, paint);
      paint.setStrokeWidth(8);
      paint.setColor(Skia.Color('#FFFFFF'));
      paint.setAlphaf(0.75);
      canvas.drawLine(34, 120, 34, 210, paint);
      canvas.drawLine(34, 232, 34, 242, paint);
      // The lid.
      paint.setStyle(PaintStyle.Fill);
      canvas.save();
      canvas.translate(140 + out * 190, 30 - out * 620 + out * out * 420);
      canvas.rotate(out * 260, 0, 0);
      paint.setColor(Skia.Color('#E8456B'));
      canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(-90, -18, 180, 34), 12, 12), paint);
      paint.setColor(Skia.Color('#F27A95'));
      canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(-90, -18, 180, 13), 8, 8), paint);
      canvas.restore();
    });
  });

  return (
    <Canvas
      style={{ width: JAR.width + PAD.x * 2, height: JAR.height + PAD.y * 2, marginHorizontal: -PAD.x, marginVertical: -PAD.y }}
      pointerEvents="none"
    >
      <Picture picture={picture} />
    </Canvas>
  );
}
/** Room around the jar for what flies out of it: the whole screen. */
const PAD = { x: 150, y: 330 };
