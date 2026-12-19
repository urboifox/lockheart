import { BlurMask, Canvas, createPicture, Group, Path, Picture, Shader, Skia } from '@shopify/react-native-skia';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { rand, STAR, stamp } from '../lib/hearts';

/** How big the print is, with room around it for its glow. */
const PRINT = 138;
const BOX = PRINT + 90;

/** The app's own fingerprint icon (Ionicons), 512 wide. */
const LINES = Skia.Path.MakeFromSVGString(
  'M63.28,202a15.29,15.29,0,0,1-7.7-2,14.84,14.84,0,0,1-5.52-20.46C69.34,147.36,128,72.25,256,72.25c55.47,0,104.12,14.57,144.53,43.29,33.26,23.57,51.9,50.25,60.78,63.1a14.79,14.79,0,0,1-4,20.79,15.52,15.52,0,0,1-21.24-4C420,172.32,371,102,256,102c-112.25,0-163,64.71-179.53,92.46A15,15,0,0,1,63.28,202ZM320.49,496a15.31,15.31,0,0,1-3.79-.43c-92.85-23-127.52-115.82-128.93-119.68l-.22-.85c-.76-2.68-19.39-66.33,9.21-103.61,13.11-17,33.05-25.72,59.38-25.72,24.48,0,42.14,7.61,54.28,23.36,10,12.86,14,28.72,17.87,44,8.13,31.82,14,48.53,47.79,50.25,14.84.75,24.59-7.93,30.12-15.32,14.95-20.15,17.55-53,6.28-82C398,228.57,346.61,158,256,158c-38.68,0-74.22,12.43-102.72,35.79C129.69,213.14,111,240.46,102,268.54c-16.69,52.28,5.2,134.46,5.41,135.21A14.83,14.83,0,0,1,96.54,422a15.39,15.39,0,0,1-18.74-10.6c-1-3.75-24.38-91.4-5.1-151.82,21-65.47,85.81-131.47,183.33-131.47,45.07,0,87.65,15.32,123.19,44.25,27.52,22.5,50,52.72,61.76,82.93,14.95,38.57,10.94,81.86-10.19,110.14-14.08,18.86-34.13,28.72-56.34,27.65-57.86-2.9-68.26-43.29-75.84-72.75-7.8-30.22-12.79-44.79-42.58-44.79-16.36,0-27.85,4.5-35,13.82-9.75,12.75-10.51,32.68-9.43,47.14a152.44,152.44,0,0,0,5.1,29.79c2.38,6,33.37,82,107.59,100.39a14.88,14.88,0,0,1,11,18.11A15.36,15.36,0,0,1,320.49,496ZM201.31,489.14a15.5,15.5,0,0,1-11.16-4.71c-37.16-39-58.18-82.61-66.09-137.14V347c-4.44-36.1,2.06-87.21,33.91-122.35,23.51-25.93,56.56-39.11,98.06-39.11,49.08,0,87.65,22.82,111.7,65.89,17.45,31.29,20.91,62.47,21,63.75a15.07,15.07,0,0,1-13.65,16.4,15.26,15.26,0,0,1-16.79-13.29h0A154,154,0,0,0,340.43,265c-18.64-32.89-47-49.61-84.51-49.61-32.4,0-57.75,9.75-75.19,29-25.14,27.75-30,70.5-26.55,98.78,6.93,48.22,25.46,86.58,58.18,120.86a14.7,14.7,0,0,1-.76,21.11A15.44,15.44,0,0,1,201.31,489.14ZM372.5,446.18c-32.5,0-60.13-9-82.24-26.89-44.42-35.79-49.4-94.08-49.62-96.54a15.27,15.27,0,0,1,30.45-2.36c.11.86,4.55,48.54,38.79,76,20.26,16.18,47.34,22.6,80.71,18.85a15.2,15.2,0,0,1,16.91,13.18,14.92,14.92,0,0,1-13.44,16.5A187,187,0,0,1,372.5,446.18ZM398.18,48.79C385.5,40.54,340.54,16,256,16c-88.74,0-133.81,27.11-143.78,34a11.59,11.59,0,0,0-1.84,1.4.36.36,0,0,1-.22.1,14.87,14.87,0,0,0-5.09,11.15A15.06,15.06,0,0,0,120.38,77.5a15.56,15.56,0,0,0,8.88-2.79c.43-.32,39.22-28.82,126.77-28.82S382.58,74.29,383,74.5a15.25,15.25,0,0,0,9.21,3A15.06,15.06,0,0,0,407.5,62.61,14.9,14.9,0,0,0,398.18,48.79Z',
)!;

/** Fills the lines: soft color, lighter at the top, with fine glitter that twinkles. Units are the icon's. */
const GLITTER = Skia.RuntimeEffect.Make(`
uniform float t;
uniform float3 ink;
uniform float3 tip;

float hash(float2 p) {
  p = fract(p * float2(0.1031, 0.1137));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x * 17.0);
}
half4 main(float2 p) {
  float3 c = mix(tip, ink, smoothstep(40.0, 420.0, p.y));
  float2 id = floor(p / 9.0);
  float h = hash(id + 50.0);
  float2 at = (id + 0.5 + 0.4 * (float2(hash(id + 11.0), hash(id + 27.0)) - 0.5)) * 9.0;
  float blink = pow(0.5 + 0.5 * sin(t * (1.0 + 2.6 * h) + h * 44.0), 4.0);
  float grain = 1.0 - smoothstep(1.4, 4.6, length(p - at));
  c = mix(c, h > 0.75 ? float3(1.0, 0.87, 0.6) : float3(1.0), grain * blink * 0.95);
  // The ends of the lines melt away.
  float fade = 1.0 - smoothstep(0.72, 1.12, length((p - 256.0) / float2(235.0, 262.0)));
  return half4(half3(c), 1.0) * fade;
}`)!;

export type PrintAt = { x: SharedValue<number>; y: SharedValue<number>; on: SharedValue<number> };
type Clock = { t: SharedValue<number>; near: SharedValue<number> };

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** A soft fingerprint made of glitter. No circle around it, only a glow in its own shape. */
export function GlitterPrint({ at, clock, ink, tip, glow }: { at: PrintAt; clock: Clock; ink: string; tip: string; glow: string }) {
  const { x, y, on } = at;
  const { t, near } = clock;
  const tones = { ink: rgb(ink), tip: rgb(tip) };
  // Nothing to redraw while there's no finger.
  const uniforms = useDerivedValue(() => ({ t: on.get() > 0 ? t.get() : 0, ...tones }));
  const halo = useDerivedValue(() => 0.75 + 0.25 * near.get());
  const style = useAnimatedStyle(() => ({
    opacity: Math.max(0, Math.min(1, on.get())),
    transform: [
      { translateX: x.get() - BOX / 2 },
      { translateY: y.get() - BOX / 2 },
      { scale: 0.8 + 0.2 * on.get() + 0.06 * near.get() + 0.015 * Math.sin(t.get() * 2.4) },
    ],
  }));
  const k = PRINT / 512;
  return (
    <Animated.View style={[s.print, style]} pointerEvents="none">
      <Canvas style={StyleSheet.absoluteFill}>
        <Group transform={[{ translateX: (BOX - PRINT) / 2 }, { translateY: (BOX - PRINT) / 2 }, { scale: k }]}>
          <Path path={LINES} color={glow} opacity={halo} style="stroke" strokeWidth={26} strokeJoin="round">
            <BlurMask blur={30} style="normal" />
          </Path>
          <Path path={LINES}>
            <Shader source={GLITTER} uniforms={uniforms} />
          </Path>
        </Group>
      </Canvas>
    </Animated.View>
  );
}

const COUNT = 170;
/** x, y, speed x, speed y, age, life, size, kind */
const N = 8;
const TONES = ['#FFFFFF', '#FFE2A8', '#FFD3DC', '#FFFFFF', '#F27A95'];

/** Moves the clock and the sparkles: they come out of each finger, more when it moves, and cross over when you're close. */
export function useSparkles(me: PrintAt, them: PrintAt) {
  const t = useSharedValue(0);
  const near = useSharedValue(0);
  const bits = useSharedValue<number[]>(Array.from({ length: COUNT * N }, () => 0));
  const next = useSharedValue(0);
  const owed = useSharedValue([0, 0]);
  const before = useSharedValue([0, 0, 0, 0]);

  useFrameCallback((frame) => {
    'worklet';
    const dt = Math.min(frame.timeSincePreviousFrame ?? 16, 50) / 1000;
    const now = t.get() + dt;
    const fingers = [me, them].map((f) => ({ x: f.x.get(), y: f.y.get(), on: f.on.get() > 0.4 }));
    const apart = Math.hypot(fingers[0]!.x - fingers[1]!.x, fingers[0]!.y - fingers[1]!.y);
    const want = fingers[0]!.on && fingers[1]!.on ? Math.max(0, Math.min(1, (330 - apart) / 230)) : 0;
    near.set(near.get() + (want - near.get()) * Math.min(1, dt * 5));

    const a = bits.get().slice();
    for (let i = 0; i < a.length; i += N) {
      if (a[i + 4]! >= a[i + 5]!) continue;
      a[i] = a[i]! + a[i + 2]! * dt;
      a[i + 1] = a[i + 1]! + a[i + 3]! * dt;
      const slow = Math.exp(-0.9 * dt);
      a[i + 2] = a[i + 2]! * slow;
      a[i + 3] = a[i + 3]! * slow;
      a[i + 4] = a[i + 4]! + dt;
    }
    const debt = owed.get().slice();
    const last = before.get();
    let n = next.get();
    fingers.forEach((f, k) => {
      if (!f.on) {
        debt[k] = 0;
        return;
      }
      const moved = Math.min(40, Math.hypot(f.x - last[k * 2]!, f.y - last[k * 2 + 1]!));
      debt[k] = debt[k]! + dt * (26 + 14 * near.get()) + moved * 0.08;
      while (debt[k]! >= 1) {
        debt[k] = debt[k]! - 1;
        const i = (n++ % COUNT) * N;
        const turn = Math.random() * Math.PI * 2;
        // Out of the print, in every direction, slowing down as they go.
        const from = 18 + 38 * Math.random();
        const speed = 45 + 70 * Math.random();
        const x = f.x + Math.cos(turn) * from;
        const y = f.y + Math.sin(turn) * from * 1.15;
        let vx = Math.cos(turn) * speed;
        let vy = Math.sin(turn) * speed - 12;
        let life = 1.2 + 0.9 * Math.random();
        const other = fingers[1 - k]!;
        if (near.get() > 0.1 && Math.random() < 0.35) {
          // Over to the other finger.
          life = 1.1 + 0.5 * Math.random();
          vx = ((other.x - x) / life) * 1.6;
          vy = ((other.y - y) / life) * 1.6;
        }
        const values = [x, y, vx, vy, 0, life, 7 + 13 * Math.random() * Math.random(), n];
        for (let j = 0; j < N; j++) a[i + j] = values[j]!;
      }
    });
    before.set(fingers.flatMap((f) => [f.x, f.y]));
    next.set(n);
    owed.set(debt);
    bits.set(a);
    t.set(now);
  });
  return { t, near, bits };
}

/** Little four-pointed stars and dots of light. */
export function Sparkles({ bits }: { bits: SharedValue<number[]> }) {
  const picture = useDerivedValue(() => {
    const a = bits.get();
    return createPicture((canvas) => {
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

const s = StyleSheet.create({ print: { position: 'absolute', left: 0, top: 0, width: BOX, height: BOX } });
