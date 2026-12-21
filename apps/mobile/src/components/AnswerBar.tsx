import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { colors, space } from '../lib/theme';
import { Icon } from './Icon';

type Props = {
  /** What you're answering or changing; null and it slides away. */
  kind: 'reply' | 'edit' | null;
  /** Whose message you answer: "yourself" or a name. */
  to?: string;
  text: string;
  disabled?: boolean;
  onClose: () => void;
};

/** Above the box you write in. Slides up from behind it, and back down when you're done. */
export function AnswerBar({ kind, to, text, disabled, onClose }: Props) {
  // What it said last, for while it slides away.
  const [last, setLast] = useState({ kind, to, text });
  if (kind && (last.kind !== kind || last.to !== to || last.text !== text)) setLast({ kind, to, text });
  const [height, setHeight] = useState(60);
  const open = useSharedValue(0);
  useEffect(() => {
    open.set(withTiming(kind ? 1 : 0, { duration: kind ? 220 : 180, easing: Easing.out(Easing.cubic) }));
  }, [kind, open]);
  const slide = useAnimatedStyle(() => ({ height: height * open.get(), opacity: Math.min(1, open.get() * 1.6) }));
  const edit = last.kind === 'edit';
  return (
    <Animated.View style={[s.clip, slide]} pointerEvents={kind ? 'auto' : 'none'}>
      <View style={s.spot} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
        <View style={s.bar}>
          {edit ? <Icon name="pencil" size={18} color={colors.rose} /> : <View style={s.line} />}
          <View style={{ flex: 1 }}>
            <Text style={s.name} numberOfLines={1}>
              {edit ? 'Edit message' : last.to ? `Replying to ${last.to}` : 'Reply'}
            </Text>
            <Text style={s.text} numberOfLines={1}>
              {last.text}
            </Text>
          </View>
          <Pressable onPress={onClose} disabled={disabled} hitSlop={12} accessibilityLabel={edit ? 'Stop editing' : 'Don’t reply'}>
            <Icon name="close-circle" size={24} color={colors.roseSoft} />
          </Pressable>
        </View>
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  clip: { overflow: 'hidden' },
  // Held at the top, so it goes down with the edge as the space closes.
  spot: { position: 'absolute', top: 0, left: 0, right: 0, paddingTop: space(2), paddingHorizontal: space(4) },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(3),
    paddingHorizontal: space(3.5),
    paddingVertical: space(2),
    borderRadius: 16,
    backgroundColor: colors.white,
  },
  line: { width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: colors.rose },
  name: { fontSize: 12, fontWeight: '800', color: colors.roseDark },
  text: { fontSize: 14, color: colors.ink, marginTop: 1 },
});
