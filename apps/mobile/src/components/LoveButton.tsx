import { Pressable, StyleSheet, Vibration } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { colors, shadow } from '../lib/theme';
import { Icon } from './Icon';

/** The heart you put on a drawing your partner sent. Fills in with a small beat. */
export function LoveButton({ loved, onPress }: { loved: boolean; onPress: () => void }) {
  const beat = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: beat.value }] }));

  const press = () => {
    if (!loved) {
      Vibration.vibrate(20);
      beat.set(
        withSequence(
          withTiming(1.3, { duration: 130, easing: Easing.out(Easing.quad) }),
          withTiming(1, { duration: 220, easing: Easing.out(Easing.cubic) }),
        ),
      );
    }
    onPress();
  };

  return (
    <Pressable
      onPress={press}
      hitSlop={6}
      style={s.button}
      accessibilityRole="button"
      accessibilityState={{ selected: loved }}
      accessibilityLabel={loved ? 'Take the heart off' : 'Love this drawing'}
    >
      <Animated.View style={style}>
        <Icon name={loved ? 'heart' : 'heart-outline'} size={24} color={loved ? colors.rose : colors.ink} />
      </Animated.View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  button: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.card,
  },
});
