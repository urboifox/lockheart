import { useEffect, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

/** A row that slides open and fades in (and back), so whatever is around it moves smoothly too. */
export function Reveal({ open, height, children }: { open: boolean; height: number; children: ReactNode }) {
  const t = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    t.value = withTiming(open ? 1 : 0, { duration: 220, easing: Easing.out(Easing.cubic) });
  }, [open, t]);
  const style = useAnimatedStyle(() => ({
    height: t.value * height,
    opacity: t.value,
    transform: [{ translateY: (1 - t.value) * 6 }],
  }));
  return (
    <Animated.View
      style={[s.clip, style]}
      pointerEvents={open ? 'auto' : 'none'}
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
    >
      {children}
    </Animated.View>
  );
}

const s = StyleSheet.create({ clip: { overflow: 'hidden' } });
