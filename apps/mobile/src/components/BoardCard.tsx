import { BOARD_CARD, type Moment } from '@lockheart/shared';
import { Image } from 'expo-image';
import { memo, useLayoutEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, ZoomIn, type SharedValue } from 'react-native-reanimated';
import { momentImage } from '../lib/moments';
import { tallText } from '../lib/tall-text';
import { colors } from '../lib/theme';
import { formatDate } from '../lib/widget-data';
import { Icon } from './Icon';

/** Which card a finger is dragging and how far, in board units. */
export type Drag = { id: SharedValue<string>; x: SharedValue<number>; y: SharedValue<number> };

const TINTS = ['#FFE4EA', '#FFF1D6', '#E6F3EA', '#E6EEFB', '#F0E8FA'];
/** The background of a card without a photo: the one you picked, or one of its own. */
export const cardColor = (m: Pick<Moment, 'id' | 'color'>) => m.color ?? TINTS[parseInt(m.id.slice(0, 4), 16) % TINTS.length]!;
/** Whether light text is needed on this color. */
export const isDark = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 < 120;
};

type Props = { moment: Moment; headers: Record<string, string>; drag: Drag; isNew: boolean };

/** One printed photo pinned to the board. Touches are handled by the board itself. */
export const BoardCard = memo(function BoardCard({ moment: m, headers, drag, isNew }: Props) {
  const x = useSharedValue(m.x);
  const y = useSharedValue(m.y);

  // The new position and the end of the drag land together, so a dropped card never jumps.
  useLayoutEffect(() => {
    if (drag.id.get() === m.id) {
      x.set(m.x);
      y.set(m.y);
      drag.id.set('');
      drag.x.set(0);
      drag.y.set(0);
    } else {
      x.set(withTiming(m.x));
      y.set(withTiming(m.y));
    }
  }, [m.id, m.x, m.y, x, y, drag]);

  const style = useAnimatedStyle(() => {
    const held = drag.id.get() === m.id;
    return {
      zIndex: held ? 1 : 0,
      transform: [
        { translateX: x.get() + (held ? drag.x.get() : 0) },
        { translateY: y.get() + (held ? drag.y.get() : 0) },
        { rotate: `${m.tilt}deg` },
        { scale: withTiming(held ? 1.07 : 1, { duration: 140 }) },
      ],
    };
  });

  return (
    <Animated.View style={[s.slot, style]}>
      <Animated.View entering={isNew ? ZoomIn.delay(350).duration(380) : undefined} style={s.card}>
        {m.photo ? (
          <Image
            source={momentImage(m, 'thumb', headers)}
            style={s.photo}
            contentFit="cover"
            transition={180}
          />
        ) : (
          <DayNote date={m.date} tint={cardColor(m)} />
        )}
        <View style={[s.caption, !m.photo && s.middle]}>
          <Text style={[s.title, tallText(m.title, 18)]} numberOfLines={1}>
            {m.title}
          </Text>
          {/* Without a photo the day is already written big. */}
          {m.photo ? <Text style={s.date}>{formatDate(m.date)}</Text> : null}
        </View>
        <View style={s.pin}>
          <Icon name="heart" size={20} color={colors.rose} />
        </View>
      </Animated.View>
    </Animated.View>
  );
});

/** Stands in for the photo: the day, written big. */
export function DayNote({ date, tint, size = PHOTO }: { date: string; tint: string; size?: number }) {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return (
    <View style={[s.note, { width: size, height: size, backgroundColor: tint }]}>
      <Text style={[s.noteDay, isDark(tint) && { color: colors.white }, { fontSize: size * 0.4, lineHeight: size * 0.46 }]}>{d}</Text>
      <Text style={[s.noteMonth, isDark(tint) && { color: colors.roseSoft }, { fontSize: size * 0.11 }]}>{new Date(y, m - 1, d).toLocaleDateString([], { month: 'long' })}</Text>
    </View>
  );
}

const EDGE = 9;
const PHOTO = BOARD_CARD.width - EDGE * 2;

/** The handwriting on the photos: Android's own cursive font. */
export const HAND = 'cursive';

const s = StyleSheet.create({
  slot: {
    position: 'absolute',
    left: -BOARD_CARD.width / 2,
    top: -BOARD_CARD.height / 2,
    width: BOARD_CARD.width,
    height: BOARD_CARD.height,
  },
  card: {
    flex: 1,
    padding: EDGE,
    backgroundColor: colors.white,
    borderRadius: 4,
    elevation: 4,
    shadowColor: '#3A1F2A',
  },
  photo: { width: PHOTO, height: PHOTO, borderRadius: 2, backgroundColor: colors.blush },
  note: { borderRadius: 2, alignItems: 'center', justifyContent: 'center' },
  noteDay: { fontFamily: HAND, color: colors.ink, includeFontPadding: false },
  noteMonth: { fontWeight: '700', color: colors.muted },
  caption: { marginTop: 4 },
  // The whole white part under the color, down to the card's edge.
  middle: { flex: 1, marginTop: 0, marginBottom: -EDGE, justifyContent: 'center' },
  title: { fontFamily: HAND, fontSize: 18, lineHeight: 25, color: colors.ink, textAlign: 'center' },
  date: { fontSize: 10.5, fontWeight: '600', color: colors.muted, textAlign: 'center' },
  pin: { position: 'absolute', top: -9, alignSelf: 'center' },
});
