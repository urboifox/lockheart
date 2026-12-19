import { BlurStyle, Canvas, createPicture, Picture, Skia, type SkCanvas } from '@shopify/react-native-skia';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { HEART, rand, stamp } from '../lib/hearts';
import { colors } from '../lib/theme';

const HEIGHT = 58;
const BUBBLE = { width: 78, height: 38 };
const STEP = 18;
/** From resting to the top of the wave. */
const SOFT = [249, 188, 203];
const STRONG = [232, 69, 107];

/** One moment of it: three hearts on a wave that never stops, and small ones that come off and drift away. */
function draw(canvas: SkCanvas, t: number) {
  'worklet';
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  const middle = HEIGHT - BUBBLE.height / 2;
  const left = BUBBLE.width / 2 - STEP;

  for (let i = 0; i < 4; i++) {
    const round = t / 2.4 + i * 0.25;
    const k = round - Math.floor(round);
    const id = Math.floor(round) * 4 + i;
    const seen = Math.min(1, k * 5) * (1 - k) * (1 - k);
    const x = left + STEP * 2 * rand(id) + 5 * Math.sin(k * 5 + id);
    paint.setColor(Skia.Color('#F2708D'));
    paint.setAlphaf(0.9 * seen);
    stamp(canvas, HEART, paint, x, middle - 4 - 34 * k, 5 + 3.5 * rand(id + 0.5), 16 * Math.sin(k * 4 + id));
  }

  for (let i = 0; i < 3; i++) {
    const phase = t * 4.4 - i * 0.95;
    const wave = 0.5 + 0.5 * Math.sin(phase);
    const up = wave * wave * (3 - 2 * wave);
    const x = left + i * STEP;
    const y = middle + 2.2 - 5.4 * up;
    const size = 11 + 4.2 * up;
    const tilt = 8 * Math.cos(phase);
    const [r, g, b] = SOFT.map((v, n) => Math.round(v + (STRONG[n]! - v) * up));
    const color = Skia.Color(`rgb(${r}, ${g}, ${b})`);
    // A soft glow under the one on top of the wave.
    const glow = Skia.Paint();
    glow.setColor(color);
    glow.setAlphaf(0.4 * up);
    glow.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 4, true));
    stamp(canvas, HEART, glow, x, y + 2, size * 1.1, tilt);
    paint.setColor(color);
    stamp(canvas, HEART, paint, x, y, size, tilt);
  }
}

/** Your partner is writing: hearts ride a wave where the message will be. */
export function TypingHearts({ on }: { on: boolean }) {
  const room = useSharedValue(0);
  const pop = useSharedValue(0);
  const t = useSharedValue(0);
  // Counts on and on, so there's no point where the animation starts over.
  const clock = useFrameCallback((frame) => {
    'worklet';
    t.set(t.get() + Math.min(frame.timeSincePreviousFrame ?? 16, 50) / 1000);
  }, false);
  useEffect(() => {
    clock.setActive(on);
    room.set(withTiming(on ? 1 : 0, { duration: on ? 260 : 170, easing: Easing.out(Easing.cubic) }));
    pop.set(on ? withSpring(1, { damping: 15, stiffness: 190, mass: 0.8 }) : withTiming(0, { duration: 150 }));
    return () => clock.setActive(false);
  }, [on, clock, room, pop]);

  const row = useAnimatedStyle(() => ({ height: HEIGHT * room.get() }));
  const bubble = useAnimatedStyle(() => ({ opacity: Math.min(1, pop.get() * 1.5), transform: [{ scale: 0.5 + 0.5 * pop.get() }] }));
  const picture = useDerivedValue(() => {
    const now = t.get();
    return createPicture((canvas) => {
      'worklet';
      draw(canvas, now);
    });
  });
  return (
    <Animated.View style={[s.row, row]} accessibilityLabel={on ? 'Typing' : undefined} pointerEvents="none">
      <Animated.View style={[s.spot, bubble]}>
        <View style={s.bubble} />
        <Canvas style={StyleSheet.absoluteFill}>
          <Picture picture={picture} />
        </Canvas>
      </Animated.View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  row: { overflow: 'hidden' },
  // Grows out of its corner, like someone starting to speak.
  spot: { position: 'absolute', left: 0, bottom: 0, width: BUBBLE.width, height: HEIGHT, transformOrigin: 'left bottom' },
  bubble: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    width: BUBBLE.width,
    height: BUBBLE.height,
    borderRadius: 20,
    borderBottomLeftRadius: 7,
    backgroundColor: colors.white,
  },
});
