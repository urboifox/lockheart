import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton } from '../components/ui';
import { API_URL } from '../lib/config';
import { useAuthHeader } from '../lib/use-auth-header';

/** A photo from the chat or the board, full screen. Pinch to look closer; it springs back when you let go. */
export default function PhotoScreen() {
  const { path, key, v } = useLocalSearchParams<{ path: string; key: string; v?: string }>();
  const query = v ? `?v=${v}` : '';
  const insets = useSafeAreaInsets();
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
  const gesture = useSimultaneousGestures(pinch, pan);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }] }));

  return (
    <View style={s.screen}>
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
      <View style={{ position: 'absolute', top: insets.top + 8, left: 16 }}>
        <IconButton icon="close" label="Close" onPress={() => router.back()} tone="glass" />
      </View>
    </View>
  );
}

const s = StyleSheet.create({ screen: { flex: 1, backgroundColor: '#1A1014' } });
