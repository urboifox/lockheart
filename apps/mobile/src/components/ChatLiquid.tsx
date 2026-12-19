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
  withTiming,
} from 'react-native-reanimated';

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
  c = mix(c, float3(1.0, 0.918, 0.937), back);
  float front = smoothstep(-1.0, 1.0, p.y - (top + swell(p.x, 2.4, 0.8) + 8.0));
  float depth = clamp((p.y - top) / size.y, 0.0, 1.0);
  c = mix(c, mix(float3(1.0, 0.886, 0.914), float3(1.0, 0.835, 0.878), depth), front);

  if (both > 0.0) {
    for (int i = 0; i < 3; i++) {
      float n = float(i);
      float y = size.y * (0.3 + 0.25 * n) + 2.2 * swell(p.x, n * 1.9, 0.35 + 0.1 * n);
      c = mix(c, float3(1.0, 0.8, 0.85), 0.22 * both * smoothstep(-1.5, 1.5, p.y - y));
    }
    for (int i = 0; i < 9; i++) {
      float n = float(i);
      float seed = fract(sin(n * 12.9898 + 4.1) * 43758.5453);
      float k = fract(t * (0.035 + 0.03 * seed) + seed * 7.0);
      float r = 9.0 + 11.0 * fract(seed * 13.7);
      float2 at = float2(size.x * (n + 0.5) / 9.0 + 14.0 * sin(t * 0.6 + n * 2.0), size.y * (1.05 - 1.15 * k));
      float d = heart((p - at) / r) * r;
      c = mix(c, float3(1.0, 0.97, 0.98), 0.6 * both * sin(k * 3.14159) * (1.0 - smoothstep(-0.8, 0.8, d)));
    }
  }
  return half4(half3(c), 1.0);
}`)!;

const FRAME_MS = 32;
const pour = { duration: 2200, easing: Easing.inOut(Easing.cubic), reduceMotion: ReduceMotion.System };

/** The chat's background: half full when you're in, full when you're both in. */
export function ChatLiquid({ here, both }: { here: boolean; both: boolean }) {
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

  const uniforms = useDerivedValue(() => ({
    size: [size.width, size.height],
    t: t.get(),
    level: level.get(),
    both: together.get(),
    slosh: slosh.get(),
  }));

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
