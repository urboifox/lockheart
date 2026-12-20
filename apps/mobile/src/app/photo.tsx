import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Picture } from '../components/Picture';
import { IconButton } from '../components/ui';
import type { PictureOf } from '../lib/pictures';
import { useOnlyPicture } from '../lib/use-only-picture';

/** A photo from the chat or the board, full screen. Pinch to look closer; it springs back when you let go. A tap leaves only the photo. */
export default function PhotoScreen() {
  const { of, id, v } = useLocalSearchParams<{ of: PictureOf; id: string; v?: string }>();
  const { alone, toggle, above, top, touches } = useOnlyPicture();
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);

  const pinch = usePinchGesture({
    onUpdate: (e) => {
      'worklet';
      scale.set(Math.min(5, Math.max(1, e.scale)));
    },
    onFinalize: () => {
      'worklet';
      scale.set(withTiming(1));
      x.set(withTiming(0));
      y.set(withTiming(0));
    },
  });
  const pan = usePanGesture({
    minPointers: 2,
    averageTouches: true,
    onUpdate: (e) => {
      'worklet';
      x.set(e.translationX);
      y.set(e.translationY);
    },
  });
  const tap = useTapGesture({ runOnJS: true, onActivate: toggle });
  const gesture = useSimultaneousGestures(pinch, pan, tap);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }] }));

  return (
    <View style={s.screen}>
      <StatusBar hidden={alone} />
      <GestureDetector gesture={gesture}>
        <Animated.View style={[StyleSheet.absoluteFill, style]} collapsable={false}>
          <Picture
            of={of}
            id={id}
            size="image"
            version={v}
            placeholderContentFit="contain"
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            transition={150}
          />
        </Animated.View>
      </GestureDetector>
      <Animated.View style={[{ position: 'absolute', top: top + 8, left: 16 }, above]} pointerEvents={touches}>
        <IconButton icon="close" label="Close" onPress={() => router.back()} tone="glass" />
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({ screen: { flex: 1, backgroundColor: '#1A1014' } });
