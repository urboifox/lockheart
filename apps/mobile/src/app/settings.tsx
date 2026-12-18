import { getTapPattern as patternById, TAP_PATTERNS, type TapPatternId } from '@lockheart/shared';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, Vibration, View } from 'react-native';
import { Button, Field, Muted, Screen } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { API_URL } from '../lib/config';
import { setTestLockScreen } from '../lib/lock-test';
import { isLockScreenAvailable, syncLatestDrawing } from '../lib/lockscreen';
import { getAutoLockScreen, getTapPattern, setAutoLockScreen, setTapPattern } from '../lib/prefs';
import { colors, radius } from '../lib/theme';
import { useCouple } from '../lib/use-couple';
import { refreshWidget } from '../lib/widget';

const toIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromIso = (s: string) => {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
};

export default function Settings() {
  const { me, signOut, setMe } = useAuth();
  const { couple, reload } = useCouple();
  const paired = !!me?.paired;

  const [date, setDate] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [savingCountdown, setSavingCountdown] = useState(false);
  const [name, setName] = useState(me?.displayName ?? '');
  const [pattern, setPattern] = useState<TapPatternId>('heartbeat');
  const [auto, setAuto] = useState(true);
  const [testing, setTesting] = useState(false);

  // Copy the saved countdown into the form whenever fresh couple data arrives
  // (state adjusted during render instead of in an effect).
  const [syncedCouple, setSyncedCouple] = useState(couple);
  if (couple && couple !== syncedCouple) {
    setSyncedCouple(couple);
    setDate(couple.countdown.date);
    setLabel(couple.countdown.label ?? '');
  }

  useFocusEffect(
    useCallback(() => {
      void getTapPattern().then(setPattern);
      void getAutoLockScreen().then(setAuto);
    }, []),
  );

  const pickDate = () =>
    DateTimePickerAndroid.open({
      value: date ? fromIso(date) : new Date(),
      mode: 'date',
      onChange: (e, d) => {
        if (e.type === 'set' && d) setDate(toIso(d));
      },
    });

  const saveCountdown = async () => {
    setSavingCountdown(true);
    try {
      await api.setCountdown({ date, label: label.trim() || null });
      await reload();
      await refreshWidget();
      Alert.alert('Saved ♡');
    } catch (err) {
      Alert.alert("Couldn't save", errorMessage(err));
    } finally {
      setSavingCountdown(false);
    }
  };

  const saveName = async () => {
    try {
      setMe(await api.updateMe(name.trim() || null));
      Alert.alert('Saved');
    } catch (err) {
      Alert.alert("Couldn't save", errorMessage(err));
    }
  };

  const choosePattern = async (id: TapPatternId) => {
    setPattern(id);
    await setTapPattern(id);
    Vibration.vibrate([...patternById(id).vibration]);
  };

  const testLock = async () => {
    setTesting(true);
    try {
      await setTestLockScreen();
      Alert.alert('Test image set', 'Lock your phone to check. Your partner’s next drawing will replace it.');
    } catch (err) {
      Alert.alert('Lock screen test failed', errorMessage(err));
    } finally {
      setTesting(false);
    }
  };

  const leave = () =>
    Alert.alert('Unpair?', 'You will stop receiving each other’s drawings. History stays with your partner.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Unpair',
        style: 'destructive',
        onPress: async () => {
          try {
            setMe(await api.pairLeave());
            await refreshWidget();
          } catch (err) {
            Alert.alert("Couldn't unpair", errorMessage(err));
          }
        },
      },
    ]);

  return (
    <Screen>
      {paired && (
        <Section title="Countdown">
          <Muted>Days until your next date or the wedding. Shown on the home screen and the widget.</Muted>
          <Pressable onPress={pickDate} style={s.dateBtn}>
            <Text style={s.dateText}>{date ? fromIso(date).toDateString() : 'Pick a date'}</Text>
          </Pressable>
          <Field label="What is it?" placeholder="our wedding" value={label} onChangeText={setLabel} maxLength={40} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Save" onPress={saveCountdown} loading={savingCountdown} style={{ flex: 1 }} />
            {date ? <Button title="Remove" variant="ghost" onPress={() => setDate(null)} style={{ flex: 1 }} /> : null}
          </View>
        </Section>
      )}

      {paired && (
        <Section title="Thinking-of-you vibration">
          <Muted>Your partner’s phone buzzes in this pattern when you tap the heart. Tap one to feel it.</Muted>
          {TAP_PATTERNS.map((p) => (
            <Pressable key={p.id} onPress={() => choosePattern(p.id)} style={[s.option, pattern === p.id && s.optionActive]}>
              <Text style={s.optionText}>
                {p.emoji} {p.label}
              </Text>
              {pattern === p.id ? <Text style={{ color: colors.rose, fontWeight: '800' }}>✓</Text> : null}
            </Pressable>
          ))}
        </Section>
      )}

      <Section title="Lock screen">
        <View style={s.switchRow}>
          <Text style={s.optionText}>Put new drawings on my lock screen</Text>
          <Switch
            value={auto}
            onValueChange={async (v) => {
              setAuto(v);
              await setAutoLockScreen(v);
              if (v) void syncLatestDrawing().catch(() => {});
            }}
            trackColor={{ true: colors.rose }}
          />
        </View>
        <Button title="Test with a sample image" variant="secondary" onPress={testLock} loading={testing} disabled={!isLockScreenAvailable} />
        {!isLockScreenAvailable && <Muted>The lock screen module isn’t in this build. Rebuild the development build.</Muted>}
      </Section>

      <Section title="You">
        <Field label="Name your partner sees" value={name} onChangeText={setName} maxLength={40} onSubmitEditing={saveName} />
        <Button title="Save name" variant="secondary" onPress={saveName} />
        <Muted>Signed in as {me?.username}</Muted>
        {couple?.partner ? <Muted>Paired with {couple.partner.displayName ?? couple.partner.username}</Muted> : null}
      </Section>

      {paired && <Button title="Unpair" variant="danger" onPress={leave} />}
      <Button title="Sign out" variant="ghost" onPress={signOut} />
      <Muted style={{ textAlign: 'center', marginTop: 16 }}>Server: {API_URL || 'not set'}</Muted>
    </Screen>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={s.section}>
      <Text style={s.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  section: { backgroundColor: colors.white, borderRadius: radius.lg, padding: 16, marginBottom: 16, gap: 8 },
  sectionTitle: { fontSize: 18, fontWeight: '800', color: colors.ink },
  dateBtn: { borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, padding: 14, marginVertical: 4 },
  dateText: { fontSize: 17, color: colors.ink },
  option: { flexDirection: 'row', justifyContent: 'space-between', padding: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  optionActive: { borderColor: colors.rose, backgroundColor: colors.blush },
  optionText: { fontSize: 16, color: colors.ink, flexShrink: 1 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
});
