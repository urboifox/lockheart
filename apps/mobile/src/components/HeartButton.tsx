import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, Vibration, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { colors, shadow } from '../lib/theme';
import { Icon } from './Icon';

const SIZE = 184;

/** The big "thinking of you" heart. Beats gently while idle; a ring ripples out when tapped. */
export function HeartButton({ onSend, partnerName }: { onSend: () => Promise<void>; partnerName: string }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const beat = useSharedValue(1);
  const press = useSharedValue(1);
  const ring = useSharedValue(0);

  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    // lub-dub, rest
    beat.value = withRepeat(
      withSequence(
        withTiming(1.03, { duration: 140, easing: Easing.out(Easing.quad) }),
        withTiming(1, { duration: 140 }),
        withTiming(1.02, { duration: 120 }),
        withTiming(1, { duration: 260 }),
        withDelay(900, withTiming(1, { duration: 0 })),
      ),
      -1,
    );
    return () => cancelAnimation(beat);
  }, [beat, focused]);

  const heartStyle = useAnimatedStyle(() => ({ transform: [{ scale: beat.value * press.value }] }));
  const ringStyle = useAnimatedStyle(() => ({
    opacity: (1 - ring.value) * 0.45,
    transform: [{ scale: 1 + ring.value * 0.7 }],
  }));

  const tap = async () => {
    // One heartbeat at a time: wait for the sent/error state to settle before the next one.
    if (state !== 'idle') return;
    Vibration.vibrate(30);
    press.value = withSequence(withTiming(0.94, { duration: 90 }), withTiming(1, { duration: 180, easing: Easing.out(Easing.quad) }));
    ring.value = 0;
    ring.value = withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) });
    setState('sending');
    try {
      await onSend();
      setState('sent');
    } catch {
      setState('error');
    }
    setTimeout(() => setState('idle'), 2400);
  };

  const label =
    state === 'sent' ? `Sent to ${partnerName}` : state === 'error' ? 'Couldn’t send, try again' : 'Tap to send a heartbeat';

  return (
    <View style={s.wrap}>
      <View style={s.stage}>
        <Animated.View style={[s.ring, ringStyle]} pointerEvents="none" />
        <Animated.View style={heartStyle}>
          <Pressable
            onPress={tap}
            disabled={state !== 'idle'}
            style={[s.button, shadow.float]}
            accessibilityRole="button"
            accessibilityLabel="Send thinking of you"
          >
            <Icon name={state === 'sent' ? 'heart-circle' : 'heart'} size={92} color={colors.white} />
          </Pressable>
        </Animated.View>
      </View>
      <Text style={s.title}>Thinking of you</Text>
      <Animated.Text key={label} entering={FadeIn.duration(200)} exiting={FadeOut.duration(120)} style={[s.sub, state === 'error' && { color: colors.danger }]}>
        {label}
      </Animated.Text>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { alignItems: 'center', marginVertical: 8 },
  stage: { width: SIZE * 1.5, height: SIZE * 1.3, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: SIZE, height: SIZE, borderRadius: SIZE / 2, backgroundColor: colors.rose },
  button: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    backgroundColor: colors.rose,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 20, fontWeight: '800', color: colors.ink },
  sub: { fontSize: 14, color: colors.muted, marginTop: 4, height: 20 },
});
