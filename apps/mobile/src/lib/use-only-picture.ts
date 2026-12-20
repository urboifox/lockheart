import { useState } from 'react';
import { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** A tap on a full screen picture hides everything around it; the next tap brings it back. */
export function useOnlyPicture() {
  const [alone, setAlone] = useState(false);
  const insets = useSafeAreaInsets();
  // Without the status bar there's no room left for it, and the buttons would jump while they fade.
  const [top] = useState(insets.top);
  const shown = useSharedValue(1);
  const toggle = () => {
    shown.set(withTiming(alone ? 1 : 0, { duration: alone ? 220 : 180 }));
    setAlone(!alone);
  };
  const above = useAnimatedStyle(() => ({ opacity: shown.get(), transform: [{ translateY: -14 * (1 - shown.get()) }] }));
  const below = useAnimatedStyle(() => ({ opacity: shown.get(), transform: [{ translateY: 24 * (1 - shown.get()) }] }));
  return { alone, toggle, above, below, top, touches: alone ? ('none' as const) : ('box-none' as const) };
}
