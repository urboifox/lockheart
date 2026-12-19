import { REACTIONS, type Reaction } from '@lockheart/shared';
import { Image } from 'expo-image';
import { Pressable, StyleSheet } from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown, Keyframe, LayoutAnimationConfig, ZoomIn } from 'react-native-reanimated';
import { STATUS_ICONS } from '../lib/status';
import { colors, radius, shadow } from '../lib/theme';
import { Icon } from './Icon';

const NAMES: Record<Reaction, string> = { heart: 'Love', overjoyed: 'So happy', missing: 'Missing you', sad: 'Sad', upset: 'Upset' };

/** A plain heart, or one of the status characters. */
export function ReactionIcon({ id, size }: { id: Reaction; size: number }) {
  if (id === 'heart') return <Icon name="heart" size={size} color={colors.rose} />;
  return <Image source={STATUS_ICONS[id]} style={{ width: size, height: size }} />;
}

/** A small pop on the spot, for a reaction that was just added or changed. */
const settle = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.55 }] },
  60: { opacity: 1, transform: [{ scale: 1.12 }] },
  100: { opacity: 1, transform: [{ scale: 1 }] },
}).duration(280);

/** The little pill on the corner of a message. Keep it mounted: what's there from the start doesn't animate. */
export function ReactionPill({ theirs, mine }: { theirs: Reaction | null; mine: Reaction | null }) {
  return (
    <LayoutAnimationConfig skipEntering>
      {theirs || mine ? (
        <Animated.View entering={FadeIn.duration(140)} style={s.pill}>
          {theirs ? (
            <Animated.View key={`theirs-${theirs}`} entering={settle}>
              <ReactionIcon id={theirs} size={21} />
            </Animated.View>
          ) : null}
          {mine ? (
            <Animated.View key={`mine-${mine}`} entering={settle}>
              <ReactionIcon id={mine} size={21} />
            </Animated.View>
          ) : null}
        </Animated.View>
      ) : null}
    </LayoutAnimationConfig>
  );
}

/** One icon after the other, with a little bounce. */
const pop = (step: number) =>
  ZoomIn.delay(60 + step * 45)
    .springify()
    .damping(11)
    .stiffness(210)
    .mass(0.7);

/** Floats over the message you're holding. The icons pop up starting from the message's side. */
export function ReactionBar({
  mine,
  fromRight,
  onPick,
}: {
  mine: Reaction | null;
  fromRight: boolean;
  onPick: (r: Reaction | null) => void;
}) {
  return (
    <Animated.View entering={FadeInDown.duration(200).easing(Easing.out(Easing.cubic))} style={s.bar}>
      {REACTIONS.map((id, i) => {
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
            <Animated.View entering={pop(fromRight ? REACTIONS.length - 1 - i : i)}>
              <ReactionIcon id={id} size={id === 'heart' ? 30 : 36} />
            </Animated.View>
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
