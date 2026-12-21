import type { Finger } from '@lockheart/shared';
import { Canvas, createPicture, Picture, Skia, type SkCanvas } from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { rand, STAR, stamp } from '../lib/hearts';

/** Fingers and embers the shader knows at once. */
const SLOTS = 26;
const EMBERS = 14;
/** An ember, the warmth left behind where a finger was, cools down in this time. */
const EMBER_S = 1.5;

/**
 * Warmth in the shape of what lies on the screen, melting into glitter at its edge. Yours is a cooler pink than your
 * partner's, and where they meet it turns golden. Made of soft capsules: `a` is x, y, radius and half length, `b` is the
 * direction (cos, sin), how warm it is, and whose (0 yours, 1 theirs, 2 and 3 the same for embers).
 */
const GLOW = Skia.RuntimeEffect.Make(`
uniform float t;
uniform float4 a[${SLOTS}];
uniform float4 b[${SLOTS}];

float hash(float2 p) {
  p = fract(p * float2(0.1031, 0.1137));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x * 17.0);
}
float noise(float2 p) {
  float2 i = floor(p);
  float2 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + float2(1.0, 0.0)), f.x), mix(hash(i + float2(0.0, 1.0)), hash(i + float2(1.0, 1.0)), f.x), f.y);
}
float3 ramp(float h, float3 edge, float3 mid, float3 core) {
  return mix(mix(edge, mid, smoothstep(0.05, 0.8, h)), core, smoothstep(0.72, 1.0, h));
}
// Fine grains that twinkle, each in its own place and rhythm.
float grains(float2 p, float cell, float much) {
  float2 id = floor(p / cell);
  float h = hash(id + 50.0);
  float2 c = (id + 0.5 + 0.5 * (float2(hash(id + 11.0), hash(id + 27.0)) - 0.5)) * cell;
  float blink = pow(0.5 + 0.5 * sin(t * (1.0 + 2.6 * h) + h * 44.0), 4.0);
  float r = cell * (0.1 + 0.14 * hash(id + 3.0));
  return step(1.0 - much, hash(id + 7.0)) * blink * (1.0 - smoothstep(r * 0.5, r, length(p - c)));
}
// Now and then a bigger one with four points.
float glint(float2 p, float cell, float much) {
  float2 id = floor(p / cell);
  float h = hash(id + 90.0);
  float2 d = abs(p - (id + 0.5 + 0.4 * (float2(hash(id + 31.0), hash(id + 57.0)) - 0.5)) * cell);
  float blink = pow(0.5 + 0.5 * sin(t * (0.8 + 1.7 * h) + h * 70.0), 10.0);
  float r = cell * 0.3 * (0.5 + 0.5 * blink);
  return step(1.0 - much, hash(id + 17.0)) * blink * smoothstep(0.0, 0.25, max(0.0, 1.0 - sqrt(d.x / r) - sqrt(d.y / r)));
}
half4 main(float2 p) {
  // The edge breathes a little, like warmth does.
  float2 q = p + 26.0 * (float2(noise(p * 0.013 + float2(t * 0.3, 0.0)), noise(p * 0.013 + float2(7.0, -t * 0.27))) - 0.5);
  float2 cold = float2(1.0);
  float2 rest = float2(0.0);
  for (int i = 0; i < ${SLOTS}; i++) {
    // The rest is empty.
    if (b[i].z <= 0.0) break;
    float2 d = q - a[i].xy;
    float u = max(abs(dot(d, b[i].xy)) - a[i].w, 0.0);
    float v = dot(d, float2(-b[i].y, b[i].x));
    float f = b[i].z * exp(-1.9 * (u * u + v * v) / (a[i].z * a[i].z));
    if (b[i].w < 0.5) cold.x *= 1.0 - f;
    else if (b[i].w < 1.5) cold.y *= 1.0 - f;
    else if (b[i].w < 2.5) rest.x = max(rest.x, f);
    else rest.y = max(rest.y, f);
  }
  float2 h = max(1.0 - cold, rest);
  float sum = 1.0 - (1.0 - h.x) * (1.0 - h.y);
  if (sum < 0.004) return half4(0.0);
  float meet = smoothstep(0.03, 0.42, h.x * h.y);
  float3 mine = ramp(sum, float3(1.0, 0.72, 0.85), float3(0.965, 0.45, 0.68), float3(0.94, 0.30, 0.57));
  float3 theirs = ramp(sum, float3(1.0, 0.72, 0.76), float3(0.965, 0.42, 0.52), float3(0.92, 0.27, 0.41));
  float3 warm = mix(mine, theirs, h.y / max(h.x + h.y, 0.001));
  warm = mix(warm, float3(1.0, 0.90, 0.80), meet * (0.62 + 0.14 * sin(t * 5.0)));
  float alpha = pow(sum, 0.85) * 0.96 * smoothstep(0.004, 0.05, sum);
  // Glitter lies where it's warm, thicker in the middle.
  float lit = smoothstep(0.03, 0.42, sum);
  if (lit <= 0.0) return half4(half3(warm * alpha), half(alpha));
  float g = min(1.0, grains(p, 4.0, 0.3 + 0.65 * lit) * 0.8 + grains(p + 40.0, 7.0, 0.3 + 0.6 * lit) + glint(p, 24.0, 0.3 + 0.4 * lit + 0.3 * meet)) * lit;
  float3 c = mix(warm * alpha, mix(float3(1.0), float3(1.0, 0.93, 0.80), hash(floor(p / 9.0))), g);
  return half4(half3(c), half(mix(alpha, 1.0, g)));
}`)!;

/** What a finger should look like: where, how wide and long, and the direction it lies in. */
type Look = { key: number; x: number; y: number; r: number; len: number; ang: number };
/** A finger as it's drawn, always on its way to its look. */
type Blob = Look & { who: 0 | 1; warm: number; held: number; gone: boolean; owed: number; leftX: number; leftY: number };
type Ember = Look & { who: 0 | 1; warm: number; age: number };

/**
 * The pressed oval as a glow, bigger than the finger because the finger covers it. Without a size it's a fingertip. Without
 * a direction it's guessed: a thumb comes in from the lower corner on its side.
 */
function lookOf(f: Omit<Finger, 'more'>, width: number, height: number): Look {
  const x = f.x * width;
  const y = f.y * height;
  const [minor, long, angle] = f.s ?? [0, 0, null];
  const half = f.s ? Math.max(6, minor * width) : 18;
  const major = f.s ? Math.max(half, long * width, angle === null ? half * 1.28 : 0) : half * 1.28;
  return {
    key: f.id ?? 0,
    x,
    y,
    r: Math.min(130, 46 + 1.9 * half),
    len: Math.min(80, (major - half) * 1.35),
    ang: angle ?? Math.atan2(y - height * 1.02, x - (x < width / 2 ? -0.12 : 1.12) * width),
  };
}
export const looksOf = (at: Finger | null, size: { width: number; height: number }): Look[] =>
  at ? [at, ...(at.more ?? [])].map((f) => lookOf(f, size.width, size.height)) : [];

const COUNT = 170;
/** x, y, speed x, speed y, age, life, size, kind */
const N = 8;
const TONES = ['#FFFFFF', '#F9B4C4', '#FFD3DC', '#FFFFFF', '#F27A95'];

type State = {
  t: SharedValue<number>;
  goals: SharedValue<[Look[], Look[]]>;
  blobs: SharedValue<Blob[]>;
  embers: SharedValue<Ember[]>;
  near: SharedValue<number>;
  bits: SharedValue<number[]>;
  next: SharedValue<number>;
};

/**
 * One frame. Out here and not in the hook: the React Compiler takes small callbacks out of hooks, and then they
 * can't be called from the UI thread anymore.
 */
function step({ t, goals, blobs, embers, near, bits, next }: State, dt: number) {
  'worklet';
  const idle = !blobs.get().length && !embers.get().length && !goals.get().some((g) => g.length);
  if (idle && !bits.get().some((v, i) => i % N === 4 && v < bits.get()[i + 1]!)) return;
  const all = blobs.get().map((b) => ({ ...b, gone: true }));
  goals.get().forEach((looks, who) => {
    for (const to of looks) {
      let b = all.find((o) => o.who === who && o.key === to.key && o.gone && o.warm > 0);
      if (!b) all.push((b = { ...to, who: who as 0 | 1, warm: 0, held: 0, gone: false, owed: 0, leftX: to.x, leftY: to.y }));
      b.gone = false;
      // Yours sticks to your finger; theirs glides over the gaps between updates.
      const quick = 1 - Math.exp(-dt * (who ? 18 : 60));
      const soft = 1 - Math.exp(-dt * 12);
      b.x += (to.x - b.x) * quick;
      b.y += (to.y - b.y) * quick;
      b.r += (to.r - b.r) * soft;
      b.len += (to.len - b.len) * soft;
      // Half a turn looks the same, so it goes the short way.
      let d = (to.ang - b.ang) % Math.PI;
      if (d > Math.PI / 2) d -= Math.PI;
      if (d < -Math.PI / 2) d += Math.PI;
      b.ang += d * soft;
    }
  });
  const coals = embers.get().flatMap((e) => (e.age + dt < EMBER_S ? [{ ...e, age: e.age + dt }] : []));
  for (const b of all) {
    b.held += dt;
    // Warmer the longer it stays. Lifted, it cools down.
    const want = b.gone ? 0 : 0.74 + 0.25 * (1 - Math.exp(-b.held / 1.6));
    b.warm += (want - b.warm) * (1 - Math.exp(-dt * (b.gone ? 3.2 : 9)));
    if (!b.gone && Math.hypot(b.x - b.leftX, b.y - b.leftY) > b.r * 0.42) {
      coals.push({ key: 0, x: b.leftX, y: b.leftY, r: b.r * 0.95, len: b.len, ang: b.ang, who: b.who, warm: b.warm * 0.62, age: 0 });
      b.leftX = b.x;
      b.leftY = b.y;
    }
  }
  const left = all.filter((b) => !b.gone || b.warm > 0.01);
  const now = left.filter((b) => !b.gone);

  let far = Infinity;
  let pair: [Blob, Blob] | null = null;
  for (const a of now)
    for (const b of now) {
      if (a.who || !b.who) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < far) [far, pair] = [d, [a, b]];
    }
  near.set(near.get() + (Math.max(0, Math.min(1, (330 - far) / 230)) - near.get()) * Math.min(1, dt * 5));

  const a = bits.get().slice();
  const slow = Math.exp(-0.9 * dt);
  for (let i = 0; i < a.length; i += N) {
    if (a[i + 4]! >= a[i + 5]!) continue;
    a[i] = a[i]! + a[i + 2]! * dt;
    a[i + 1] = a[i + 1]! + a[i + 3]! * dt;
    a[i + 2] = a[i + 2]! * slow;
    a[i + 3] = a[i + 3]! * slow;
    a[i + 4] = a[i + 4]! + dt;
  }
  let n = next.get();
  for (const b of now) {
    // However many fingers, about as many sparkles.
    b.owed += (dt * (26 + 14 * near.get())) / Math.sqrt(now.filter((o) => o.who === b.who).length);
    while (b.owed >= 1) {
      b.owed -= 1;
      const i = (n++ % COUNT) * N;
      const turn = Math.random() * Math.PI * 2;
      // Out of the glow, in every direction, slowing down as they go.
      const along = (Math.random() * 2 - 1) * b.len;
      const from = b.r * (0.35 + 0.6 * Math.random());
      const speed = 35 + 65 * Math.random();
      const x = b.x + Math.cos(b.ang) * along + Math.cos(turn) * from;
      const y = b.y + Math.sin(b.ang) * along + Math.sin(turn) * from;
      let vx = Math.cos(turn) * speed;
      let vy = Math.sin(turn) * speed - 12;
      let life = 1.2 + 0.9 * Math.random();
      const other = pair?.[b.who ? 0 : 1];
      if (other && near.get() > 0.1 && Math.random() < 0.35) {
        // Over to the other finger.
        life = 1.1 + 0.5 * Math.random();
        vx = ((other.x - x) / life) * 1.6;
        vy = ((other.y - y) / life) * 1.6;
      }
      const values = [x, y, vx, vy, 0, life, 7 + 13 * Math.random() * Math.random(), n];
      for (let j = 0; j < N; j++) a[i + j] = values[j]!;
    }
  }
  next.set(n);
  bits.set(a);
  blobs.set(left);
  embers.set(coals.slice(-EMBERS));
  t.set(t.get() + dt);
}

/** Everything that glows and sparkles. `show` says where your fingers (0) or your partner's (1) are now, in points. */
export function useWarmth() {
  const t = useSharedValue(0);
  const goals = useSharedValue<[Look[], Look[]]>([[], []]);
  const blobs = useSharedValue<Blob[]>([]);
  const embers = useSharedValue<Ember[]>([]);
  const near = useSharedValue(0);
  const bits = useSharedValue<number[]>(Array.from({ length: COUNT * N }, () => 0));
  const next = useSharedValue(0);

  useFrameCallback((frame) => {
    'worklet';
    step({ t, goals, blobs, embers, near, bits, next }, Math.min(frame.timeSincePreviousFrame ?? 16, 50) / 1000);
  });
  return useMemo(
    () => ({
      t,
      blobs,
      embers,
      bits,
      show: (who: 0 | 1, looks: Look[]) =>
        goals.modify((g) => {
          'worklet';
          g[who] = looks as never;
          return g;
        }),
    }),
    [t, blobs, embers, bits, goals],
  );
}

type Warmth = Pick<ReturnType<typeof useWarmth>, 't' | 'blobs' | 'embers' | 'bits'>;

const STRIP = 16;
/** The place all glows cover together, as flat pieces that don't overlap: x, y, width, height. Five numbers per glow, see `spots`. */
export function warmStrips(spots: number[]): [number, number, number, number][] {
  'worklet';
  let top = Infinity;
  let bottom = -Infinity;
  for (let i = 0; i < spots.length; i += 5) {
    const down = Math.abs(spots[i + 3]!) + spots[i + 4]!;
    top = Math.min(top, spots[i + 1]! - down);
    bottom = Math.max(bottom, spots[i + 1]! + down);
  }
  const out: [number, number, number, number][] = [];
  for (let y = Math.floor(top / STRIP) * STRIP; y < bottom; y += STRIP) {
    const parts: [number, number][] = [];
    for (let i = 0; i < spots.length; i += 5) {
      const [x, my, ax, ay, reach] = [spots[i]!, spots[i + 1]!, spots[i + 2]!, spots[i + 3]!, spots[i + 4]!];
      // The part of its length that this strip is in reach of.
      let from = -1;
      let to = 1;
      if (Math.abs(ay) > 0.01) {
        const p = (y - reach - my) / ay;
        const q = (y + STRIP + reach - my) / ay;
        from = Math.max(-1, Math.min(p, q));
        to = Math.min(1, Math.max(p, q));
      } else if (my < y - reach || my > y + STRIP + reach) continue;
      if (from >= to) continue;
      const [a, b] = [my + from * ay, my + to * ay];
      const away = Math.max(0, y - Math.max(a, b), Math.min(a, b) - y - STRIP);
      const half = Math.sqrt(Math.max(0, reach * reach - away * away));
      const [l, r] = [x + from * ax, x + to * ax];
      parts.push([Math.min(l, r) - half, Math.max(l, r) + half]);
    }
    parts.sort((a, b) => a[0] - b[0]);
    let last: [number, number] | null = null;
    for (const part of parts) {
      if (last && part[0] <= last[1]) last[1] = Math.max(last[1], part[1]);
      else {
        if (last) out.push([last[0], y, last[1] - last[0], STRIP]);
        last = part;
      }
    }
    if (last) out.push([last[0], y, last[1] - last[0], STRIP]);
  }
  return out;
}

function drawGlow(canvas: SkCanvas, t: number, blobs: Blob[], embers: Ember[]) {
  'worklet';
  const a: number[] = [];
  const b: number[] = [];
  // Each one's middle, its half length across and down, and how far it reaches.
  const spots: number[] = [];
  const add = (l: Look, r: number, warm: number, who: number) => {
    if (a.length >= SLOTS * 4 || warm <= 0) return;
    a.push(l.x, l.y, r, l.len);
    b.push(Math.cos(l.ang), Math.sin(l.ang), warm, who);
    spots.push(l.x, l.y, l.len * Math.cos(l.ang), l.len * Math.sin(l.ang), r * 1.75 + 14);
  };
  // It starts small and spreads while you hold.
  for (const o of blobs)
    add(o, o.r * (0.72 + 0.28 * Math.min(1, o.warm / 0.74)) * (0.9 + 0.5 * (1 - Math.exp(-o.held / 2.2))), o.warm, o.who);
  for (const e of embers) add(e, e.r, e.warm * (1 - e.age / EMBER_S) ** 1.6, e.who + 2);
  if (!a.length) return;
  while (a.length < SLOTS * 4) {
    a.push(0, 0, 1, 0);
    b.push(1, 0, 0, 0);
  }
  const paint = Skia.Paint();
  paint.setShader(GLOW.makeShader([t, ...a, ...b]));
  // Only where something is warm: the shader is too much work for a whole screen, or for what lies between two fingers.
  // Without smooth edges, so no dot is painted twice where two pieces touch.
  paint.setAntiAlias(false);
  for (const [x, y, w, h] of warmStrips(spots)) canvas.drawRect(Skia.XYWHRect(x, y, w, h), paint);
}

/** Little four-pointed stars and dots of light. */
function drawSparkles(canvas: SkCanvas, a: number[]) {
  'worklet';
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  for (let i = 0; i < a.length; i += N) {
    const k = a[i + 4]! / a[i + 5]!;
    if (!a[i + 5] || k >= 1) continue;
    const id = a[i + 7]!;
    const light = Math.sin(k * Math.PI);
    paint.setColor(Skia.Color(TONES[id % TONES.length]!));
    paint.setAlphaf(light * (0.65 + 0.35 * Math.sin(a[i + 4]! * 9 + id)));
    if (id % 3 === 0) canvas.drawCircle(a[i]!, a[i + 1]!, a[i + 6]! * 0.16, paint);
    else stamp(canvas, STAR, paint, a[i]!, a[i + 1]!, a[i + 6]! * (0.6 + 0.6 * light), 20 * (rand(id) - 0.5));
  }
}

/** The warmth of both your fingers, with the sparkles that come out of it. */
export function WarmGlow({ warmth }: { warmth: Warmth }) {
  const { t, blobs, embers, bits } = warmth;
  const picture = useDerivedValue(() => {
    const [time, fingers, coals, stars] = [t.get(), blobs.get(), embers.get(), bits.get()];
    return createPicture((canvas) => {
      'worklet';
      drawGlow(canvas, time, fingers, coals);
      drawSparkles(canvas, stars);
    });
  });
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Canvas style={StyleSheet.absoluteFill}>
        <Picture picture={picture} />
      </Canvas>
    </View>
  );
}
