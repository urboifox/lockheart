import { STATUSES, type Status, type StatusId } from '@lockheart/shared';
import { Image } from 'expo-image';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { formatAgo } from '../lib/format';
import { STATUS_ICONS, statusLabel } from '../lib/status';
import { colors, radius, shadow, space } from '../lib/theme';
import { useNow } from '../lib/use-now';
import { Icon } from './Icon';
import { Press } from './Press';

type Props = {
  partnerName: string;
  partner: Status | null;
  mine: Status | null;
  onPressMine: () => void;
  onPressPartner: () => void;
};

/** How the two of you are doing right now, side by side. Tap your half to change it. */
export function StatusCard({ partnerName, partner, mine, onPressMine, onPressPartner }: Props) {
  return (
    <View style={s.card}>
      <Half name={partnerName} status={partner} empty="No status yet" onPress={onPressPartner} />
      <View style={s.divider} />
      <Half name="You" status={mine} empty="How are you?" onPress={onPressMine} add />
    </View>
  );
}

type HalfProps = { name: string; status: Status | null; empty: string; onPress: () => void; add?: boolean };

function Half({ name, status, empty, onPress, add }: HalfProps) {
  const now = useNow();
  return (
    <Press
      onPress={onPress}

      style={({ pressed }) => [s.half, { transform: [{ scale: pressed ? 0.96 : 1 }] }]}
      accessibilityRole="button"
      accessibilityLabel={`${name}: ${status ? statusLabel(status.id) : empty}`}
    >
      {status ? (
        <Animated.View key={status.id + status.at} entering={ZoomIn.duration(260)}>
          <Image source={STATUS_ICONS[status.id]} style={s.icon} />
        </Animated.View>
      ) : (
        <View style={s.blank}>
          <Icon name={add ? 'add' : 'heart-outline'} size={22} color={colors.roseSoft} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={s.name} numberOfLines={1}>
          {name}
          {status ? ` · ${formatAgo(status.at, now)}` : ''}
        </Text>
        <Text style={[s.label, !status && s.labelEmpty]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
          {status ? statusLabel(status.id) : empty}
        </Text>
      </View>
    </Press>
  );
}

/** Contents of the status sheet. */
export function StatusPicker({ current, onPick }: { current: StatusId | null; onPick: (id: StatusId | 'clear') => void }) {
  return (
    <View>
      <Text style={s.sheetTitle}>How are you?</Text>
      {(['feeling', 'doing'] as const).map((kind) => (
        <View key={kind}>
          <Text style={s.section}>{kind === 'feeling' ? 'I’m feeling' : 'I’m'}</Text>
          <View style={s.grid}>
            {STATUSES.filter((x) => x.kind === kind).map((x) => {
              const active = x.id === current;
              return (
                <Pressable
                  key={x.id}
                  onPress={() => onPick(x.id)}
                  style={({ pressed }) => [s.cell, active && s.cellActive, { transform: [{ scale: pressed ? 0.92 : 1 }] }]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={x.label}
                >
                  <Image source={STATUS_ICONS[x.id]} style={s.cellIcon} />
                  <Text style={[s.cellText, active && { color: colors.roseDark }]} numberOfLines={1} adjustsFontSizeToFit>
                    {x.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
      {current ? (
        <Pressable onPress={() => onPick('clear')} style={({ pressed }) => [s.clear, pressed && { opacity: 0.6 }]}>
          <Text style={s.clearText}>Clear my status</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { flexDirection: 'row', marginTop: space(2.5), backgroundColor: colors.white, borderRadius: radius.lg, ...shadow.card },
  half: { flex: 1, borderRadius: radius.lg, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', gap: space(2), paddingVertical: space(2.5), paddingHorizontal: space(3) },
  divider: { width: 1, marginVertical: space(3.5), backgroundColor: colors.line },
  icon: { width: 48, height: 48 },
  blank: {
    width: 44,
    height: 44,
    margin: 2,
    borderRadius: 22,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.roseSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontSize: 12, color: colors.muted },
  label: { fontSize: 15, fontWeight: '800', color: colors.ink, marginTop: 1 },
  labelEmpty: { fontWeight: '600', color: colors.muted },
  sheetTitle: { fontSize: 20, fontWeight: '800', color: colors.ink },
  section: { fontSize: 13, fontWeight: '700', color: colors.muted, marginTop: space(4), marginBottom: space(1.5) },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space(1) },
  cell: { width: '25%', alignItems: 'center', paddingVertical: space(2), paddingHorizontal: 2, borderRadius: radius.md },
  cellActive: { backgroundColor: colors.blush },
  cellIcon: { width: 54, height: 54 },
  cellText: { fontSize: 12, fontWeight: '700', color: colors.ink, marginTop: 3 },
  clear: { alignItems: 'center', justifyContent: 'center', minHeight: 44, marginTop: space(1) },
  clearText: { fontSize: 15, fontWeight: '600', color: colors.muted },
});
