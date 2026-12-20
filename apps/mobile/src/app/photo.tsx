import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { IconButton } from '../components/ui';
import { API_URL } from '../lib/config';
import { useAuthHeader } from '../lib/use-auth-header';
import { useOnlyPicture } from '../lib/use-only-picture';

/** A photo from the chat or the board, full screen. Pinch to look closer; it springs back when you let go. A tap leaves only the photo. */
export default function PhotoScreen() {
  const { path, key, v } = useLocalSearchParams<{ path: string; key: string; v?: string }>();
  const query = v ? `?v=${v}` : '';
  const { alone, toggle, above, top, touches } = useOnlyPicture();
  const headers = useAuthHeader();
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
          {headers ? (
            <Image
              source={{ uri: `${API_URL}${path}/image${query}`, headers, cacheKey: key }}
              placeholder={{ uri: `${API_URL}${path}/thumb${query}`, headers, cacheKey: key.replace(/^(\w+)-/, '$1-thumb-') }}
              placeholderContentFit="contain"
              style={StyleSheet.absoluteFill}
              contentFit="contain"
              transition={150}
            />
          ) : null}
        </Animated.View>
      </GestureDetector>
      <Animated.View style={[{ position: 'absolute', top: top + 8, left: 16 }, above]} pointerEvents={touches}>
        <IconButton icon="close" label="Close" onPress={() => router.back()} tone="glass" />
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({ screen: { flex: 1, backgroundColor: '#1A1014' } });
