import { Canvas, Fill, Shader, Skia } from '@shopify/react-native-skia';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Easing,
  ReduceMotion,
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { SECONDS, TIDE, type Magic } from '../lib/magic';
import type { Show } from '../lib/use-magic';

/**
 * Soft pink liquid with a slow swell. `level`: how full, 0 to 1. `both`: fades in a calm current
 * through the full glass and little hearts drifting up. `slosh`: extra waves while it's being poured.
 */
const LIQUID = Skia.RuntimeEffect.Make(`
uniform float2 size;
uniform float t;
uniform float level;
uniform float both;
uniform float slosh;
// The mood an effect brings: how far it's in, and the liquid's colors while it lasts.
uniform float mood;
uniform float bands;
uniform float3 behind;
uniform float3 light;
uniform float3 deep;
uniform float3 band0;
uniform float3 band1;
uniform float3 band2;

float swell(float x, float shift, float speed) {
  float w = size.x;
  float a = 7.0 + 12.0 * slosh;
  return a * sin(x / w * 5.2 + t * speed + shift) + a * 0.55 * sin(x / w * 9.4 - t * speed * 1.35 + shift * 2.0);
}

float heart(float2 p) {
  p.x = abs(p.x);
  p.y = 0.55 - p.y;
  if (p.x + p.y > 1.0) return length(p - float2(0.25, 0.75)) - 0.35355;
  float m = 0.5 * max(p.x + p.y, 0.0);
  float2 q = p - float2(m, m);
  float2 r = p - float2(0.0, 1.0);
  return sqrt(min(dot(r, r), dot(q, q))) * sign(p.x - p.y);
}

half4 main(float2 p) {
  float3 c = float3(1.0, 0.969, 0.973);
  float top = size.y * (1.0 - level) - 40.0 * level;

  float back = smoothstep(-1.0, 1.0, p.y - (top + swell(p.x, 0.0, 0.55) - 12.0));
  c = mix(c, mix(float3(1.0, 0.918, 0.937), behind, mood), back);
  float front = smoothstep(-1.0, 1.0, p.y - (top + swell(p.x, 2.4, 0.8) + 8.0));
  float depth = clamp((p.y - top) / size.y, 0.0, 1.0);
  float3 surface = mix(float3(1.0, 0.886, 0.914), light, mood);
  float3 bottom = mix(float3(1.0, 0.835, 0.878), deep, mood);
  c = mix(c, mix(surface, bottom, depth), front);

  if (both > 0.0 || mood > 0.0) {
    for (int i = 0; i < 3; i++) {
      float n = float(i);
      float y = size.y * (0.3 + 0.25 * n) + 2.2 * swell(p.x, n * 1.9, 0.35 + 0.1 * n);
      float3 own = i == 0 ? band0 : (i == 1 ? band1 : band2);
      float there = front * smoothstep(-1.5, 1.5, p.y - y);
      c = mix(c, mix(float3(1.0, 0.8, 0.85), own, mood), mix(0.22 * both, bands, mood) * there);
    }
    for (int i = 0; i < 9; i++) {
      float n = float(i);
      float seed = fract(sin(n * 12.9898 + 4.1) * 43758.5453);
      float k = fract(t * (0.035 + 0.03 * seed) + seed * 7.0);
      float r = 9.0 + 11.0 * fract(seed * 13.7);
      float2 at = float2(size.x * (n + 0.5) / 9.0 + 14.0 * sin(t * 0.6 + n * 2.0), size.y * (1.05 - 1.15 * k));
      float d = heart((p - at) / r) * r;
      c = mix(c, float3(1.0, 0.97, 0.98), 0.6 * both * (1.0 - mood) * sin(k * 3.14159) * (1.0 - smoothstep(-0.8, 0.8, d)));
    }
  }
  return half4(half3(c), 1.0);
}`)!;

/** What the liquid turns into during an effect: how full, how clear its currents are, and six colors. */
type Mood = { level: number; bands: number; colors: [string, string, string, string, string, string] };
const MOODS: Record<Magic, Mood> = {
  love: { level: 1, bands: 0.4, colors: ['#FCCFD9', '#FBC0CD', '#F08DA4', '#F9B1C1', '#F6A2B5', '#F294AA'] },
  miss: { level: 1, bands: 0.3, colors: ['#FFE6EC', '#FFDFE7', '#FBC9D5', '#FFD3DD', '#FBC9D5', '#F9BFCD'] },
  night: { level: 1, bands: 0.6, colors: ['#8C72B4', '#3A2E61', '#9A658F', '#4A3A74', '#5E4782', '#7C568A'] },
  morning: { level: 1, bands: 0.6, colors: ['#FFE9C4', '#FFE6BC', '#FFAA9C', '#FFD9A8', '#FFC79E', '#FFB59A'] },
  kiss: { level: 1, bands: 0.35, colors: ['#FFDCE4', '#FFD6DF', '#F9A9BB', '#FDC5D1', '#FBB6C6', '#F9A9BB'] },
  hug: { level: 1, bands: 0.3, colors: ['#FFDCE4', '#FBC6D1', '#F48DA4', '#F9B3C2', '#F7A0B4', '#F48DA4'] },
  laugh: { level: 1, bands: 0.55, colors: ['#FFF3DC', '#FFEBC8', '#FFC4CE', '#FFDFC8', '#FFD2CB', '#FFC4CE'] },
  sad: { level: 0.62, bands: 0.35, colors: ['#E3E8F5', '#D8DFF2', '#B4C2E6', '#CAD4EE', '#BDCAEA', '#AEBDE4'] },
  party: { level: 1, bands: 0.9, colors: ['#FFF0C9', '#FFE6A8', '#F9BDCA', '#CFEBDD', '#D3DEFA', '#F9BDCA'] },
};
const CALM = [1, 0.3, ...Array.from({ length: 18 }, () => 1)];
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const numbers = (m: Mood) => [m.level, m.bands, ...m.colors.flatMap(rgb)];

const FRAME_MS = 32;
const pour = { duration: 2200, easing: Easing.inOut(Easing.cubic), reduceMotion: ReduceMotion.System };

type Props = {
  here: boolean;
  both: boolean;
  /** Every new number shakes it up. */
  splash?: number;
  /** An effect going on: the same liquid rises and changes color, then turns back. */
  show?: Show;
};

/** Pink liquid: half full when you're in, full when you're both in. */
export function ChatLiquid({ here, both, splash = 0, show = null }: Props) {
  const [size, setSize] = useState({ width: 1, height: 1 });
  const still = useReducedMotion();
  const t = useSharedValue(0);
  const level = useSharedValue(0);
  const together = useSharedValue(0);
  const slosh = useSharedValue(0);

  // About 30 frames a second is plenty for something this slow, and easier on the battery.
  const last = useSharedValue(0);
  const clock = useFrameCallback((frame) => {
    'worklet';
    const passed = frame.timestamp - last.get();
    if (passed < FRAME_MS) return;
    last.set(frame.timestamp);
    t.set(t.get() + Math.min(passed, 100) / 1000);
  }, false);
  useEffect(() => {
    clock.setActive(here && !still);
    return () => clock.setActive(false);
  }, [clock, here, still]);

  useEffect(() => {
    level.set(withTiming(here ? (both ? 1 : 0.5) : 0, here ? pour : { duration: 0 }));
    together.set(withTiming(here && both ? 1 : 0, pour));
    if (!here) return;
    slosh.set(1);
    slosh.set(withTiming(0, { duration: 4200, easing: Easing.out(Easing.quad) }));
  }, [here, both, level, together, slosh]);

  useEffect(() => {
    if (!splash) return;
    slosh.set(withSequence(withTiming(2, { duration: 260 }), withTiming(0, { duration: 3600, easing: Easing.out(Easing.quad) })));
  }, [splash, slosh]);

  const mood = useSharedValue(0);
  const look = useSharedValue<number[]>(CALM);
  useEffect(() => {
    if (!show) return;
    const next = numbers(MOODS[show.magic]);
    // Straight from one effect into another: the colors flow over too.
    look.set(mood.get() < 0.02 ? next : withTiming(next, { duration: 1800, easing: Easing.inOut(Easing.quad) }));
    const { rise, fall } = TIDE[show.magic];
    const hold = SECONDS[show.magic] - rise - fall;
    const ease = Easing.inOut(Easing.cubic);
    mood.set(
      withSequence(
        withTiming(1, { duration: rise * 1000, easing: ease }),
        withDelay(hold * 1000, withTiming(0, { duration: fall * 1000, easing: ease })),
      ),
    );
  }, [show, look, mood]);

  const uniforms = useDerivedValue(() => {
    const k = mood.get();
    const l = look.get();
    return {
      size: [size.width, size.height],
      t: t.get(),
      mood: k,
      bands: l[1]!,
      behind: l.slice(2, 5),
      light: l.slice(5, 8),
      deep: l.slice(8, 11),
      band0: l.slice(11, 14),
      band1: l.slice(14, 17),
      band2: l.slice(17, 20),
      level: level.get() + (l[0]! - level.get()) * k,
      both: together.get(),
      slosh: slosh.get(),
    };
  });

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
    >
      <Canvas style={StyleSheet.absoluteFill}>
        <Fill>
          <Shader source={LIQUID} uniforms={uniforms} />
        </Fill>
      </Canvas>
    </View>
  );
}
