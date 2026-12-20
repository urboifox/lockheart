import { useEffect, useRef, type ComponentRef } from 'react';
import { AppState, Pressable, StyleSheet, View, type GestureResponderEvent, type PressableProps } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

const INK = {
  /** On white, cream and blush. */
  pink: 'rgba(232,69,107,0.17)',
  /** On rose and on photos. */
  white: 'rgba(255,255,255,0.3)',
  red: 'rgba(198,40,40,0.15)',
};

type Props = PressableProps & { ripple?: keyof typeof INK };

/**
 * A Pressable with a ripple that grows from your finger and stays inside the round corners.
 * (Android's own one is always a rectangle here.) Give it its corners with `borderRadius` in `style`.
 */
export function Press({ ripple = 'pink', style, children, onPressIn, onPressOut, ...props }: Props) {
  const area = useRef<ComponentRef<typeof View>>(null);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const reach = useSharedValue(0);
  const grown = useSharedValue(0);
  const seen = useSharedValue(0);

  // Something opened over the app: gone, instead of frozen until you're back.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') seen.set(0);
    });
    return () => sub.remove();
  }, [seen]);

  const start = (e: GestureResponderEvent) => {
    onPressIn?.(e);
    const { pageX, pageY } = e.nativeEvent;
    area.current?.measureInWindow((left, top, width, height) => {
      const at = { x: pageX - left, y: pageY - top };
      x.set(at.x);
      y.set(at.y);
      // As far as the corner that's furthest away.
      reach.set(Math.hypot(Math.max(at.x, width - at.x), Math.max(at.y, height - at.y)));
      grown.set(0);
      grown.set(withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) }));
      seen.set(1);
    });
  };
  const end = (e: GestureResponderEvent) => {
    onPressOut?.(e);
    // A quick tap still gets to show it.
    seen.set(withDelay(90, withTiming(0, { duration: 320 })));
  };
  const circle = useAnimatedStyle(() => {
    const r = reach.get();
    return {
      width: 2 * r,
      height: 2 * r,
      borderRadius: r,
      opacity: seen.get(),
      transform: [{ translateX: x.get() - r }, { translateY: y.get() - r }, { scale: 0.12 + 0.88 * grown.get() }],
    };
  });

  const look = StyleSheet.flatten(typeof style === 'function' ? style({ pressed: false, hovered: false } as never) : style);
  const corners = look && {
    borderRadius: look.borderRadius,
    borderTopLeftRadius: look.borderTopLeftRadius,
    borderTopRightRadius: look.borderTopRightRadius,
    borderBottomLeftRadius: look.borderBottomLeftRadius,
    borderBottomRightRadius: look.borderBottomRightRadius,
  };
  return (
    <Pressable {...props} style={style} onPressIn={start} onPressOut={end}>
      {(state) => (
        <>
          {typeof children === 'function' ? children(state) : children}
          <View ref={area} style={[StyleSheet.absoluteFill, s.clip, corners]} pointerEvents="none" collapsable={false}>
            <Animated.View style={[s.circle, { backgroundColor: INK[ripple] }, circle]} />
          </View>
        </>
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({ clip: { overflow: 'hidden' }, circle: { position: 'absolute', left: 0, top: 0 } });
