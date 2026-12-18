import { getTapPattern as patternById, TAP_PATTERNS, type TapPatternId } from '@lockheart/shared';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, Vibration, View } from 'react-native';
import { Button, Screen } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { pickPhoto } from '../lib/photo';
import { getTapPattern, setTapPattern } from '../lib/prefs';
import { colors, radius } from '../lib/theme';
import { useCouple } from '../lib/use-couple';
import { daysUntilLocal, formatDistance } from '../lib/widget-data';

export default function Home() {
  const { couple } = useCouple();
  const [pattern, setPattern] = useState<TapPatternId>('heartbeat');
  const [tapping, setTapping] = useState(false);
  const [sentAt, setSentAt] = useState<number | null>(null);

  useFocusEffect(
    useCallback(() => {
      void getTapPattern().then(setPattern);
    }, []),
  );

  const partnerName = couple?.partner?.displayName ?? 'your love';
  const days = couple?.countdown.date ? daysUntilLocal(couple.countdown.date) : null;

  const drawOnPhoto = () => {
    Alert.alert('Draw on a photo', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Camera', onPress: () => void openPhoto('camera') },
      { text: 'Gallery', onPress: () => void openPhoto('library') },
    ]);
  };
  const openPhoto = async (source: 'camera' | 'library') => {
    const uri = await pickPhoto(source);
    if (uri) router.push({ pathname: '/draw', params: { photo: uri } });
  };

  const tap = async () => {
    setTapping(true);
    Vibration.vibrate(40);
    try {
      await api.tap(pattern);
      setSentAt(Date.now());
      setTimeout(() => setSentAt(null), 2500);
    } catch (err) {
      Alert.alert("Couldn't send", errorMessage(err));
    } finally {
      setTapping(false);
    }
  };

  const choosePattern = async (id: TapPatternId) => {
    setPattern(id);
    await setTapPattern(id);
    Vibration.vibrate([...patternById(id).vibration]);
  };

  return (
    <Screen>
      <View style={s.header}>
        <Text style={s.hello}>You & {partnerName}</Text>
        <Pressable onPress={() => router.push('/settings')} hitSlop={12} accessibilityLabel="Settings">
          <Text style={{ fontSize: 24 }}>⚙️</Text>
        </Pressable>
      </View>

      <View style={s.cards}>
        <Pressable style={s.card} onPress={() => router.push('/settings')}>
          <Text style={s.cardBig}>{days == null ? '♡' : days === 0 ? 'Today' : Math.abs(days)}</Text>
          <Text style={s.cardSmall}>
            {days == null
              ? 'Set a countdown'
              : days >= 0
                ? `day${days === 1 ? '' : 's'} until ${couple?.countdown.label || 'our date'}`
                : `days since ${couple?.countdown.label || 'our date'}`}
          </Text>
        </Pressable>
        <View style={s.card}>
          <Text style={s.cardBig}>{formatDistance(couple?.distanceKm ?? null)}</Text>
          <Text style={s.cardSmall}>{couple?.distanceKm == null ? 'distance unknown yet' : 'apart'}</Text>
        </View>
      </View>

      <Button title="✏️  Draw" onPress={() => router.push('/draw')} big />
      <Button title="🖼️  Draw on a photo" variant="secondary" onPress={drawOnPhoto} big />

      <Pressable
        onPress={tap}
        disabled={tapping}
        style={({ pressed }) => [s.heart, { transform: [{ scale: pressed ? 0.94 : 1 }] }]}
        accessibilityLabel="Send thinking of you"
      >
        <Text style={s.heartEmoji}>{sentAt ? '💞' : '❤️'}</Text>
        <Text style={s.heartText}>{sentAt ? 'Sent!' : 'Thinking of you'}</Text>
      </Pressable>

      <View style={s.patterns}>
        {TAP_PATTERNS.map((p) => (
          <Pressable key={p.id} onPress={() => choosePattern(p.id)} style={[s.chip, pattern === p.id && s.chipActive]}>
            <Text style={[s.chipText, pattern === p.id && { color: colors.white }]}>
              {p.emoji} {p.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <Button title="Our drawings" variant="ghost" onPress={() => router.push('/history')} />
    </Screen>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  hello: { fontSize: 26, fontWeight: '800', color: colors.ink, flexShrink: 1 },
  cards: { flexDirection: 'row', gap: 12, marginBottom: 16 },
  card: { flex: 1, backgroundColor: colors.white, borderRadius: radius.lg, padding: 16, alignItems: 'center', elevation: 1 },
  cardBig: { fontSize: 30, fontWeight: '800', color: colors.rose },
  cardSmall: { fontSize: 13, color: colors.muted, textAlign: 'center', marginTop: 2 },
  heart: {
    marginTop: 20,
    alignSelf: 'center',
    width: 190,
    height: 190,
    borderRadius: 95,
    backgroundColor: colors.blush,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  heartEmoji: { fontSize: 72 },
  heartText: { fontSize: 15, fontWeight: '700', color: colors.roseDark, marginTop: 4 },
  patterns: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginVertical: 16 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  chipActive: { backgroundColor: colors.rose, borderColor: colors.rose },
  chipText: { fontSize: 13, color: colors.ink, fontWeight: '600' },
});
