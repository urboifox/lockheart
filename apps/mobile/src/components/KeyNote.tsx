import { router } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';
import Animated, { FadeInDown, FadeOut } from 'react-native-reanimated';
import { useKeys } from '../lib/keys-state';
import { colors, radius, space } from '../lib/theme';
import { Icon } from './Icon';

/** A small pill on home when there's something to do about your key. */
export function KeyNote({ partner }: { partner: string }) {
  const { status, saved, readable, move, sealed } = useKeys();
  const text =
    status === 'cheating'
      ? 'Something’s wrong with your key'
      : status === 'partner_needs_key'
        ? `${partner}’s phone needs your key`
        : status === 'none'
          ? 'Lock your chat'
          : status === 'ready' && !saved
            ? 'Save your recovery code'
            : status === 'ready' && sealed && (readable || move?.left)
              ? 'Lock your older messages too'
              : null;
  if (!text) return null;
  return (
    <Animated.View entering={FadeInDown.duration(400)} exiting={FadeOut.duration(200)} style={s.wrap}>
      <Pressable onPress={() => router.push('/keys')} style={({ pressed }) => [s.pill, pressed && { opacity: 0.7 }]} hitSlop={6}>
        <Icon name="lock-closed-outline" size={15} color={colors.roseDark} />
        <Text style={s.text}>{text}</Text>
        <Icon name="chevron-forward" size={13} color={colors.roseDark} />
      </Pressable>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  wrap: { alignItems: 'flex-start', marginBottom: space(3) },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.blush,
    borderRadius: radius.pill,
    paddingHorizontal: space(3),
    height: 30,
  },
  text: { fontSize: 13, fontWeight: '700', color: colors.roseDark },
});
