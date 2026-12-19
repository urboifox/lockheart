import { Canvas, createPicture, Picture, Skia } from '@shopify/react-native-skia';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { cancelAnimation, Easing, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import { HEART, rand, STAR, stamp } from '../lib/hearts';

const PINKS = ['#F48DA4', '#FFFFFF', '#F7A9BA', '#F2708D', '#FFE4EA'];
const SECONDS = 2.4;

/** Hearts and sparkles flying out of one spot. Mount it with a new key for every burst. */
export function HeartBurst({ x, y }: { x: number; y: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withTiming(SECONDS, { duration: SECONDS * 1000, easing: Easing.linear }));
    return () => cancelAnimation(t);
  }, [t]);
  const picture = useDerivedValue(() => {
    const now = t.get();
    return createPicture((canvas) => {
      'worklet';
      if (now >= SECONDS) return;
      const paint = Skia.Paint();
      paint.setAntiAlias(true);
      for (let i = 0; i < 54; i++) {
        const a = (i / 54) * Math.PI * 2 + rand(i);
        const far = (90 + 240 * rand(i + 7)) * (1 - Math.exp(-3 * now));
        const size = (12 + 24 * rand(i + 3)) * Math.min(1, now * 7);
        paint.setColor(Skia.Color(i % 3 ? PINKS[i % PINKS.length]! : i % 2 ? '#FFFFFF' : '#FFDFA0'));
        paint.setAlphaf(Math.max(0, Math.min(1, (SECONDS - now) / 0.9)));
        // Every third one is a sparkle.
        stamp(
          canvas,
          i % 3 ? HEART : STAR,
          paint,
          x + Math.cos(a) * far,
          y + Math.sin(a) * far + 70 * now * now,
          size,
          40 * Math.sin(now * 3 + i),
        );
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
