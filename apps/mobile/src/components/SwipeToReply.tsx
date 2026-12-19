import type { ReactNode } from 'react';
import { StyleSheet, Vibration, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { colors } from '../lib/theme';
import { Icon } from './Icon';

const FAR_ENOUGH = 52;

/** Drag a message to the right to answer it. */
export function SwipeToReply({ enabled, onReply, children }: { enabled: boolean; onReply: () => void; children: ReactNode }) {
  const x = useSharedValue(0);
  const reply = () => {
    Vibration.vibrate(12);
    onReply();
  };
  const pan = usePanGesture({
    enabled,
    maxPointers: 1,
    // Sideways only, so scrolling the chat stays smooth.
    activeOffsetX: 16,
    failOffsetY: [-10, 10],
    onUpdate: (e) => {
      'worklet';
      const d = Math.max(0, e.translationX - 16);
      // Gets heavier past the point where it counts.
      x.set(d < FAR_ENOUGH ? d : FAR_ENOUGH + (d - FAR_ENOUGH) * 0.2);
    },
    onDeactivate: () => {
      'worklet';
      if (x.get() >= FAR_ENOUGH) scheduleOnRN(reply);
    },
    onFinalize: () => {
      'worklet';
      x.set(withTiming(0, { duration: 180 }));
    },
  });
  const row = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const hint = useAnimatedStyle(() => {
    const k = Math.min(1, x.get() / FAR_ENOUGH);
    return { opacity: k, transform: [{ scale: 0.6 + 0.4 * k }] };
  });
  return (
    <GestureDetector gesture={pan}>
      <View collapsable={false}>
        <Animated.View style={[s.hint, hint]} pointerEvents="none">
          <Icon name="arrow-undo" size={18} color={colors.rose} />
        </Animated.View>
        <Animated.View style={row}>{children}</Animated.View>
      </View>
    </GestureDetector>
  );
}

const s = StyleSheet.create({
  hint: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 36, alignItems: 'center', justifyContent: 'center' },
});
