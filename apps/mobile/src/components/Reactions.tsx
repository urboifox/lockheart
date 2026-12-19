import { REACTIONS, type Reaction } from '@lockheart/shared';
import { Image } from 'expo-image';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { STATUS_ICONS } from '../lib/status';
import { colors, radius, shadow, space } from '../lib/theme';
import { Icon, type IconName } from './Icon';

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

export type MessageAction = { react: Reaction | null } | 'reply' | 'pin' | 'edit' | 'delete';

/** What you can do with a message: react, reply, put its photo on the board, delete your own. */
export function MessageMenu({
  mine,
  canPin,
  canEdit,
  canDelete,
  done,
}: {
  mine: Reaction | null;
  canPin: boolean;
  canEdit: boolean;
  canDelete: boolean;
  done: (a: MessageAction) => void;
}) {
  return (
    <View>
      <View style={s.row}>
        {REACTIONS.map((id) => {
          const on = id === mine;
          return (
            <Pressable
              key={id}
              onPress={() => done({ react: on ? null : id })}
              style={({ pressed }) => [s.choice, on && s.chosen, { transform: [{ scale: pressed ? 0.88 : 1 }] }]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={NAMES[id]}
            >
              <ReactionIcon id={id} size={id === 'heart' ? 34 : 40} />
            </Pressable>
          );
        })}
      </View>
      <View style={{ gap: space(2), marginTop: space(4) }}>
        <Row icon="arrow-undo-outline" label="Reply" onPress={() => done('reply')} />
        {canPin ? <Row icon="images-outline" label="Pin to our board" onPress={() => done('pin')} /> : null}
        {canEdit ? <Row icon="pencil" label="Edit" onPress={() => done('edit')} /> : null}
        {canDelete ? <Row icon="trash-outline" label="Delete for both of you" onPress={() => done('delete')} danger /> : null}
      </View>
    </View>
  );
}

function Row({ icon, label, onPress, danger }: { icon: IconName; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.action, danger && { backgroundColor: colors.dangerSoft }, pressed && { opacity: 0.7 }]}
      accessibilityRole="button"
    >
      <Icon name={icon} size={22} color={danger ? colors.danger : colors.roseDark} />
      <Text style={[s.actionText, danger && { color: colors.danger }]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    gap: 3,
    marginTop: -9,
    marginHorizontal: 10,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.cream,
    ...shadow.card,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  choice: { width: 58, height: 58, borderRadius: 29, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  chosen: { backgroundColor: colors.blush, borderWidth: 2, borderColor: colors.rose },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(3),
    backgroundColor: colors.white,
    borderRadius: radius.md,
    paddingHorizontal: space(4),
    minHeight: 56,
  },
  actionText: { fontSize: 17, fontWeight: '700', color: colors.ink },
});
