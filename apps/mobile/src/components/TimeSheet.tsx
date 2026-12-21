import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
// This one takes the finger for itself, so scrolling doesn't pull the sheet down.
import { ScrollView } from 'react-native-gesture-handler';
import { colors, radius, space } from '../lib/theme';

const ROW = 46;
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);
const pad = (n: number) => String(n).padStart(2, '0');
const uses12Hours = () => new Intl.DateTimeFormat([], { hour: 'numeric' }).resolvedOptions().hour12 ?? false;

/** Contents of the time sheet: wheels for hour and minute. Passes "HH:MM", or 'clear' for no time. */
export function TimeSheet({ title, value, done }: { title: string; value: string | null; done: (v: string | null) => void }) {
  const [twelve] = useState(uses12Hours);
  const [start] = useState(() => {
    const [h, m] = (value ?? '19:00').split(':').map(Number) as [number, number];
    return { h, m: Math.min(11, Math.round(m / 5)) };
  });
  // With AM/PM the wheel starts at 12, as on a clock.
  const [hour, setHour] = useState(twelve ? start.h % 12 : start.h);
  const [minute, setMinute] = useState(start.m);
  const [pm, setPm] = useState(start.h >= 12);
  const hours = twelve ? [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(String) : Array.from({ length: 24 }, (_, i) => pad(i));

  return (
    <View>
      <Text style={s.title}>{title}</Text>
      <View style={s.wheels}>
        <View style={s.band} pointerEvents="none" />
        <Wheel items={hours} index={hour} onChange={setHour} label="Hour" />
        <Text style={s.colon}>:</Text>
        <Wheel items={MINUTES.map(pad)} index={minute} onChange={setMinute} label="Minute" />
        {twelve && (
          <View style={s.half}>
            {[false, true].map((v) => (
              <Pressable
                key={String(v)}
                onPress={() => setPm(v)}
                style={[s.halfBtn, pm === v && s.halfActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: pm === v }}
              >
                <Text style={[s.halfText, pm === v && { color: colors.white }]}>{v ? 'PM' : 'AM'}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
      <View style={s.actions}>
        <Pressable onPress={() => done(value ? 'clear' : null)} style={({ pressed }) => [s.cancel, pressed && { opacity: 0.6 }]}>
          <Text style={s.cancelText}>{value ? 'Remove time' : 'Cancel'}</Text>
        </Pressable>
        <Pressable
          onPress={() => done(`${pad(twelve ? hour + (pm ? 12 : 0) : hour)}:${pad(MINUTES[minute]!)}`)}
          style={({ pressed }) => [s.confirm, pressed && { transform: [{ scale: 0.97 }] }]}
        >
          <Text style={s.confirmText}>Set time</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Wheel({ items, index, onChange, label }: { items: string[]; index: number; onChange: (i: number) => void; label: string }) {
  const [first] = useState(index);
  const pick = (y: number) => onChange(Math.max(0, Math.min(items.length - 1, Math.round(y / ROW))));
  return (
    <ScrollView
      style={s.wheel}
      contentContainerStyle={{ paddingVertical: ROW }}
      contentOffset={{ x: 0, y: first * ROW }}
      snapToInterval={ROW}
      decelerationRate="fast"
      showsVerticalScrollIndicator={false}
      scrollEventThrottle={32}
      onScroll={(e) => pick(e.nativeEvent.contentOffset.y)}
      accessibilityLabel={label}
    >
      {items.map((t, i) => (
        <View key={t} style={s.item}>
          <Text style={[s.itemText, i === index && s.itemActive]}>{t}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  title: { fontSize: 20, fontWeight: '800', color: colors.ink },
  wheels: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: ROW * 3, marginTop: space(4), marginBottom: space(2) },
  band: { position: 'absolute', left: 0, right: 0, top: ROW, height: ROW, borderRadius: radius.md, backgroundColor: colors.white },
  wheel: { flexGrow: 0, width: 76, height: ROW * 3 },
  item: { height: ROW, alignItems: 'center', justifyContent: 'center' },
  itemText: { fontSize: 22, fontWeight: '600', color: colors.roseSoft },
  itemActive: { fontSize: 26, fontWeight: '800', color: colors.ink },
  colon: { fontSize: 24, fontWeight: '800', color: colors.ink, marginBottom: 3 },
  half: { marginLeft: space(4), gap: space(1.5) },
  halfBtn: { width: 58, height: 40, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.blush },
  halfActive: { backgroundColor: colors.rose },
  halfText: { fontSize: 15, fontWeight: '800', color: colors.roseDark },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space(3), gap: space(3) },
  cancel: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 50 },
  cancelText: { fontSize: 16, fontWeight: '600', color: colors.muted },
  confirm: { flex: 1.4, alignItems: 'center', justifyContent: 'center', minHeight: 52, borderRadius: radius.pill, backgroundColor: colors.rose },
  confirmText: { fontSize: 17, fontWeight: '800', color: colors.white },
});
