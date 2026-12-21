import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
// This one takes the finger for itself, so scrolling doesn't pull the sheet down.
import { ScrollView } from 'react-native-gesture-handler';
import Animated, { FadeIn } from 'react-native-reanimated';
import { colors, radius, space } from '../lib/theme';
import { Icon } from './Icon';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export const toIsoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromIso = (s: string) => {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
};
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** Days to show for a month, Monday first, padded with nulls so weeks line up. */
function monthGrid(year: number, month: number): (Date | null)[] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7; // Monday = 0
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) cells.push(new Date(year, month, d));
  while (cells.length % 7) cells.push(null);
  return cells;
}

/**
 * Month calendar for the date sheet: pick a day, then confirm. Tap the month title to jump
 * between years quickly (useful for "together since" dates years ago).
 */
export function CalendarSheet({
  title,
  value,
  maxToday,
  minToday,
  onDone,
}: {
  title: string;
  value: string | null;
  maxToday?: boolean;
  minToday?: boolean;
  onDone: (iso: string | null) => void;
}) {
  const today = useMemo(() => new Date(), []);
  const initial = value ? fromIso(value) : today;
  const [selected, setSelected] = useState<Date | null>(value ? initial : null);
  const [view, setView] = useState({ year: initial.getFullYear(), month: initial.getMonth() });
  const [pickingYear, setPickingYear] = useState(false);

  const cells = monthGrid(view.year, view.month);
  const isOut = (d: Date) => (!!maxToday && d.getTime() > today.getTime()) || (!!minToday && d < today && !sameDay(d, today));
  const atMax = !!maxToday && view.year === today.getFullYear() && view.month === today.getMonth();
  const shift = (n: number) =>
    setView((v) => {
      const d = new Date(v.year, v.month + n, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });

  const thisYear = today.getFullYear();
  const years = minToday
    ? Array.from({ length: 5 }, (_, i) => thisYear + i)
    : Array.from({ length: maxToday ? 61 : 71 }, (_, i) => thisYear - 60 + i).filter((y) => !maxToday || y <= thisYear);

  return (
    <View>
      <Text style={s.title}>{title}</Text>
      <View style={s.header}>
        <Pressable onPress={() => shift(-1)} hitSlop={10} style={s.nav} accessibilityLabel="Previous month" disabled={pickingYear}>
          <Icon name="chevron-back" size={22} color={pickingYear ? colors.line : colors.ink} />
        </Pressable>
        <Pressable onPress={() => setPickingYear((p) => !p)} style={s.monthBtn} accessibilityLabel="Choose year">
          <Text style={s.month}>
            {MONTHS[view.month]} {view.year}
          </Text>
          <Icon name={pickingYear ? 'chevron-up' : 'chevron-down'} size={16} color={colors.muted} />
        </Pressable>
        <Pressable onPress={() => shift(1)} hitSlop={10} style={s.nav} accessibilityLabel="Next month" disabled={pickingYear || atMax}>
          <Icon name="chevron-forward" size={22} color={pickingYear || atMax ? colors.line : colors.ink} />
        </Pressable>
      </View>

      {pickingYear ? (
        <Animated.View entering={FadeIn.duration(160)} style={s.yearsBox}>
          <ScrollView
            contentContainerStyle={s.years}
            ref={(r) => {
              // Start scrolled near the year being viewed (4 per row, ~52px per row).
              const row = Math.floor(years.indexOf(view.year) / 4);
              if (r && row > 1) setTimeout(() => r.scrollTo({ y: (row - 1) * 52, animated: false }), 0);
            }}
          >
            {years.map((y) => (
              <Pressable
                key={y}
                onPress={() => {
                  setView((v) => ({ year: y, month: maxToday && y === thisYear ? Math.min(v.month, today.getMonth()) : v.month }));
                  setPickingYear(false);
                }}
                style={[s.year, y === view.year && s.yearActive]}
              >
                <Text style={[s.yearText, y === view.year && s.yearTextActive]}>{y}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </Animated.View>
      ) : (
        <Animated.View key={`${view.year}-${view.month}`} entering={FadeIn.duration(160)}>
          <View style={s.week}>
            {WEEKDAYS.map((d, i) => (
              <Text key={i} style={s.weekday}>
                {d}
              </Text>
            ))}
          </View>
          <View style={s.grid}>
            {cells.map((d, i) => {
              if (!d) return <View key={i} style={s.cell} />;
              const active = !!selected && sameDay(d, selected);
              const isToday = sameDay(d, today);
              const disabled = isOut(d);
              return (
                <Pressable key={i} style={s.cell} onPress={() => setSelected(d)} disabled={disabled} accessibilityLabel={toIsoDate(d)}>
                  {/* A new view when picked: adding a background to a live one can lose its round corners on Android. */}
                  <View key={active ? 'on' : 'off'} style={[s.day, isToday && !active && s.today, active && s.dayActive]}>
                    <Text style={[s.dayText, disabled && { color: colors.line }, isToday && { fontWeight: '800' }, active && s.dayTextActive]}>
                      {d.getDate()}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </Animated.View>
      )}

      <View style={s.actions}>
        <Pressable onPress={() => onDone(null)} style={({ pressed }) => [s.cancel, pressed && { opacity: 0.6 }]}>
          <Text style={s.cancelText}>Cancel</Text>
        </Pressable>
        <Pressable
          onPress={() => selected && onDone(toIsoDate(selected))}
          disabled={!selected}
          style={({ pressed }) => [s.confirm, !selected && { opacity: 0.5 }, pressed && { transform: [{ scale: 0.97 }] }]}
        >
          <Text style={s.confirmText}>Set date</Text>
        </Pressable>
      </View>
    </View>
  );
}

const CELL = `${100 / 7}%` as const;

const s = StyleSheet.create({
  title: { fontSize: 20, fontWeight: '800', color: colors.ink },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space(3), marginBottom: space(2) },
  nav: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  monthBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 40, borderRadius: radius.pill },
  month: { fontSize: 17, fontWeight: '800', color: colors.ink },
  week: { flexDirection: 'row', marginBottom: 2 },
  weekday: { width: CELL, textAlign: 'center', fontSize: 12, fontWeight: '700', color: colors.muted },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: CELL, height: 46, alignItems: 'center', justifyContent: 'center' },
  day: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  today: { borderWidth: 1.5, borderColor: colors.roseSoft },
  dayActive: { backgroundColor: colors.rose },
  dayText: { fontSize: 16, fontWeight: '600', color: colors.ink },
  dayTextActive: { color: colors.white, fontWeight: '800' },
  yearsBox: { height: 46 * 6 + 20 },
  years: { flexDirection: 'row', flexWrap: 'wrap', paddingVertical: 4 },
  year: { width: '25%', height: 52, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  yearActive: { backgroundColor: colors.rose },
  yearText: { fontSize: 16, fontWeight: '600', color: colors.ink },
  yearTextActive: { color: colors.white, fontWeight: '800' },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space(3), gap: space(3) },
  cancel: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 50 },
  cancelText: { fontSize: 16, fontWeight: '600', color: colors.muted },
  confirm: { flex: 1.4, alignItems: 'center', justifyContent: 'center', minHeight: 52, borderRadius: radius.pill, backgroundColor: colors.rose },
  confirmText: { fontSize: 17, fontWeight: '800', color: colors.white },
});
