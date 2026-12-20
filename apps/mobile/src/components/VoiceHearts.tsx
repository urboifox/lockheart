import { Canvas, createPicture, Picture, Skia, type SkCanvas } from '@shopify/react-native-skia';
import { StyleSheet, View } from 'react-native';
import { useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { HEART, stamp } from '../lib/hearts';

const WIDTH = 240;
const HEIGHT = 250;
const COLORS = ['#E8456B', '#F2708D', '#F7A9BA', '#FFFFFF'];
/** Born at `x`, `y`; `t` is how old it is. */
type Heart = { x: number; y: number; vx: number; size: number; life: number; t: number; seed: number };

function draw(canvas: SkCanvas, hearts: Heart[]) {
  'worklet';
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  for (const h of hearts) {
    const k = h.t / h.life;
    // Quick off the microphone, then slower and slower, swaying.
    const up = 200 * (1 - Math.exp(-1.5 * h.t)) * (0.55 + 0.45 * h.seed);
    const x = h.x + h.vx * h.t + 9 * Math.sin(h.t * 2.6 + h.seed * 9) * Math.min(1, h.t);
    const size = h.size * Math.min(1, 0.3 + k * 5);
    paint.setColor(Skia.Color(COLORS[Math.floor(h.seed * 97) % COLORS.length]!));
    paint.setAlphaf(0.92 * Math.min(1, k * 8) * Math.min(1, (1 - k) * 1.9));
    stamp(canvas, HEART, paint, x, h.y - up, size, 22 * Math.sin(h.t * 2.1 + h.seed * 7));
  }
}

/** Your voice turns into hearts: they fly off the microphone while you talk, more and bigger the louder you are. */
export function VoiceHearts({ level, right, bottom }: { level: SharedValue<number>; right: number; bottom: number }) {
  const hearts = useSharedValue<Heart[]>([]);
  const rest = useSharedValue(0);
  useFrameCallback((frame) => {
    'worklet';
    const dt = Math.min(frame.timeSincePreviousFrame ?? 16, 50) / 1000;
    const loud = level.get();
    const next: Heart[] = [];
    for (const h of hearts.get()) if (h.t + dt < h.life) next.push({ ...h, t: h.t + dt });
    rest.set(rest.get() - dt);
    if (loud > 0.16 && rest.get() <= 0 && next.length < 26) {
      const seed = Math.random();
      next.push({
        x: WIDTH - 30 + (seed - 0.5) * 30,
        y: HEIGHT - 26,
        // To the left, clear of the lock.
        vx: -26 - 58 * Math.random(),
        size: 9 + 8 * Math.random() + 12 * loud,
        life: 1.5 + 0.9 * Math.random(),
        t: 0,
        seed,
      });
      rest.set(0.17 - 0.12 * loud);
    }
    if (next.length || hearts.get().length) hearts.set(next);
  });
  const picture = useDerivedValue(() => {
    const now = hearts.get();
    return createPicture((canvas) => {
      'worklet';
      draw(canvas, now);
    });
  });
  return (
    <View style={[s.spot, { right, bottom }]} pointerEvents="none">
      <Canvas style={StyleSheet.absoluteFill}>
        <Picture picture={picture} />
      </Canvas>
    </View>
  );
}

const s = StyleSheet.create({ spot: { position: 'absolute', width: WIDTH, height: HEIGHT } });
