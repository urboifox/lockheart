import { REACTIONS, type Reaction } from '@lockheart/shared';
import { Image } from 'expo-image';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { STATUS_ICONS } from '../lib/status';
import { colors, radius, shadow } from '../lib/theme';
import { Icon } from './Icon';

const NAMES: Record<Reaction, string> = { heart: 'Love', overjoyed: 'So happy', missing: 'Missing you', sad: 'Sad', upset: 'Upset' };

/** A plain heart, or one of the status characters. */
export function ReactionIcon({ id, size }: { id: Reaction; size: number }) {
  if (id === 'heart') return <Icon name="heart" size={size} color={colors.rose} />;
  return <Image source={STATUS_ICONS[id]} style={{ width: size, height: size }} />;
}

/** The little pill on the corner of a message. */
export function ReactionPill({ reactions }: { reactions: Reaction[] }) {
  return (
    <View style={s.pill}>
      {reactions.map((id, i) => (
        <ReactionIcon key={i} id={id} size={21} />
      ))}
    </View>
  );
}

/** Floats over the message you're holding. */
export function ReactionBar({ mine, onPick }: { mine: Reaction | null; onPick: (r: Reaction | null) => void }) {
  return (
    <Animated.View entering={ZoomIn.duration(160)} style={s.bar}>
      {REACTIONS.map((id) => {
        const on = id === mine;
        return (
          <Pressable
            key={id}
            onPress={() => onPick(on ? null : id)}
            style={({ pressed }) => [s.choice, on && s.chosen, { transform: [{ scale: pressed ? 0.85 : 1 }] }]}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={NAMES[id]}
          >
            <ReactionIcon id={id} size={id === 'heart' ? 30 : 36} />
          </Pressable>
        );
      })}
    </Animated.View>
  );
}

export const REACTION_BAR = { width: 266, height: 58 };

const s = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    gap: 3,
    alignSelf: 'flex-start',
    marginTop: -7,
    marginHorizontal: 10,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.cream,
    ...shadow.card,
  },
  bar: {
    width: REACTION_BAR.width,
    height: REACTION_BAR.height,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.white,
    ...shadow.card,
    elevation: 8,
  },
  choice: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  chosen: { backgroundColor: colors.blush },
});
