import { useEffect, useRef, useState, type ComponentRef } from 'react';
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
/** Where the finger is and how far the furthest corner. `n` counts the touches. */
type Touch = { n: number; x: number; y: number; reach: number; down: boolean };

/**
 * A Pressable with a ripple that grows from your finger and stays inside the round corners.
 * (Android's own one is always a rectangle here.) Give it its corners with `borderRadius` in `style`.
 * Until it's touched it's nothing more than a Pressable, so a screen full of them opens just as fast.
 */
export function Press({ ripple = 'pink', style, children, onPressIn, onPressOut, ...props }: Props) {
  const self = useRef<ComponentRef<typeof View>>(null);
  const [touch, setTouch] = useState<Touch | null>(null);

  const start = (e: GestureResponderEvent) => {
    onPressIn?.(e);
    const { pageX, pageY } = e.nativeEvent;
    self.current?.measureInWindow((left, top, width, height) => {
      const x = pageX - left;
      const y = pageY - top;
      const reach = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
      setTouch((t) => ({ n: (t?.n ?? 0) + 1, x, y, reach, down: true }));
    });
  };
  const end = (e: GestureResponderEvent) => {
    onPressOut?.(e);
    setTouch((t) => t && { ...t, down: false });
  };

  return (
    <Pressable {...props} ref={self} style={style} onPressIn={start} onPressOut={end}>
      {(state) => (
        <>
          {typeof children === 'function' ? children(state) : children}
          {touch ? <Ink key={touch.n} touch={touch} color={INK[ripple]} style={style} /> : null}
        </>
      )}
    </Pressable>
  );
}

function Ink({ touch, color, style }: { touch: Touch; color: string; style: PressableProps['style'] }) {
  const { x, y, reach, down } = touch;
  const grown = useSharedValue(0);
  const seen = useSharedValue(1);
  useEffect(() => {
    grown.set(withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) }));
    // Something opened over the app: gone, instead of frozen until you're back.
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') seen.set(0);
    });
    return () => sub.remove();
  }, [grown, seen]);
  useEffect(() => {
    // A quick tap still gets to show it.
    if (!down) seen.set(withDelay(90, withTiming(0, { duration: 320 })));
  }, [down, seen]);
  const circle = useAnimatedStyle(() => ({ opacity: seen.get(), transform: [{ scale: 0.12 + 0.88 * grown.get() }] }));

  const look = StyleSheet.flatten(typeof style === 'function' ? style({ pressed: false, hovered: false } as never) : style);
  const corners = look && {
    borderRadius: look.borderRadius,
    borderTopLeftRadius: look.borderTopLeftRadius,
    borderTopRightRadius: look.borderTopRightRadius,
    borderBottomLeftRadius: look.borderBottomLeftRadius,
    borderBottomRightRadius: look.borderBottomRightRadius,
  };
  return (
    <View style={[StyleSheet.absoluteFill, s.clip, corners]} pointerEvents="none">
      <Animated.View
        style={[
          s.circle,
          { left: x - reach, top: y - reach, width: 2 * reach, height: 2 * reach, borderRadius: reach, backgroundColor: color },
          circle,
        ]}
      />
    </View>
  );
}

const s = StyleSheet.create({ clip: { overflow: 'hidden' }, circle: { position: 'absolute' } });
