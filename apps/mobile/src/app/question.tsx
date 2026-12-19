import { ANSWER_MAX, type DailyQuestion, type PastQuestion } from '@lockheart/shared';
import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { toIsoDate } from '../components/CalendarSheet';
import { Icon } from '../components/Icon';
import { Button, Muted } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { STATUS_ICONS } from '../lib/status';
import { tallText } from '../lib/tall-text';
import { colors, pinkCaret, radius, shadow, space } from '../lib/theme';
import { toast } from '../lib/toast';
import { useCouple } from '../lib/use-couple';
import { usePoll } from '../lib/use-poll';
import { formatDate } from '../lib/widget-data';

type History = { items: PastQuestion[]; nextBefore: string | null; total: number; savedTotal: number };

/** One question a day. Your partner's answer shows once you have answered too. Below: every day you both answered. */
export default function Question() {
  const insets = useSafeAreaInsets();
  const { couple } = useCouple();
  const name = couple?.partner ? (couple.partner.displayName ?? couple.partner.username) : 'Your love';
  const [today, setToday] = useState<DailyQuestion | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [favorites, setFavorites] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  // Only the newest request counts, so switching quickly never mixes the two lists.
  const request = useRef(0);

  const load = useCallback(async (saved: boolean, before?: string) => {
    const id = ++request.current;
    try {
      const page = await api.pastQuestions({ saved, before });
      if (id !== request.current) return;
      setHistory((prev) => ({ ...page, items: before && prev ? [...prev.items, ...page.items] : page.items }));
    } catch (err) {
      if (id === request.current) setError(errorMessage(err));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load(favorites);
    }, [load, favorites]),
  );

  usePoll(() => {
    api.question(toIsoDate(new Date())).then(
      (q) => {
        setToday(q);
        setError(null);
      },
      (err) => setError(errorMessage(err)),
    );
  }, 5000);

  if (!today) {
    return <View style={s.center}>{error ? <Muted>{error}</Muted> : <ActivityIndicator color={colors.rose} size="large" />}</View>;
  }

  const save = async () => {
    const answer = text.trim();
    if (!answer) return;
    setSaving(true);
    try {
      setToday(await api.answerQuestion(today.day, answer));
      setEditing(false);
      setText('');
    } catch (err) {
      toast(errorMessage(err), true);
    } finally {
      setSaving(false);
    }
  };

  /** Shows at once; goes back if it couldn't be saved. */
  const keep = async (day: string, saved: boolean) => {
    const show = (on: boolean) => {
      setToday((q) => (q?.day === day ? { ...q, saved: on } : q));
      setHistory(
        (h) =>
          h && {
            ...h,
            savedTotal: h.savedTotal + (on ? 1 : -1),
            items: h.items.map((p) => (p.day === day ? { ...p, saved: on } : p)),
          },
      );
    };
    show(saved);
    try {
      await api.saveAnswers(day, saved);
    } catch (err) {
      show(!saved);
      toast(errorMessage(err), true);
    }
  };

  const both = today.mine != null && today.theirs != null;
  const writing = !both && (today.mine == null || editing);
  // Today's has its own card; among the favorites it's listed like the others.
  const past = history?.items.filter((p) => favorites || p.day !== today.day) ?? [];
  const hasHistory = !!history && (favorites || past.length > 0);

  const head = (
    <View style={{ gap: space(3) }}>
      <Animated.View key={today.day} entering={FadeInDown.duration(360)} style={s.card}>
        <Image source={both ? STATUS_ICONS.overjoyed : STATUS_ICONS.happy} style={s.face} />
        {both ? (
          <View style={s.cardHeart}>
            <KeepButton saved={today.saved} onPress={() => void keep(today.day, !today.saved)} />
          </View>
        ) : null}
        <Text style={s.today}>Today · {formatDate(today.day)}</Text>
        <Text style={s.question}>{today.question}</Text>

        {both ? (
          <Animated.View entering={FadeIn.duration(400)} style={s.wide}>
            <Answer who={name} text={today.theirs!} />
            <Answer who="You" text={today.mine!} mine />
          </Animated.View>
        ) : writing ? (
          <View style={s.wide}>
            {today.partnerAnswered ? <Locked name={name} /> : null}
            <TextInput
              {...pinkCaret}
              value={text}
              onChangeText={setText}
              multiline
              maxLength={ANSWER_MAX}
              placeholder="Your answer"
              placeholderTextColor={colors.muted}
              style={[s.input, tallText(text, 16)]}
            />
            <Button title={editing ? 'Save' : 'Answer'} icon="heart" onPress={() => void save()} loading={saving} disabled={!text.trim()} />
            {today.partnerAnswered ? null : <Text style={s.hint}>You’ll see each other’s answer once you’ve both written one.</Text>}
          </View>
        ) : (
          <View style={s.wide}>
            <Answer who="You" text={today.mine!} mine />
            <Text style={s.hint}>Waiting for {name}’s answer</Text>
            <Button
              title="Change my answer"
              variant="ghost"
              onPress={() => {
                setText(today.mine ?? '');
                setEditing(true);
              }}
            />
          </View>
        )}
      </Animated.View>

      {hasHistory ? (
        <View style={s.tabs}>
          <Tab label="All answers" count={history.total} on={!favorites} onPress={() => setFavorites(false)} />
          <Tab label="Favorites" count={history.savedTotal} on={favorites} onPress={() => setFavorites(true)} />
        </View>
      ) : null}
      {hasHistory && past.length === 0 ? (
        <Muted style={{ textAlign: 'center', marginTop: space(4) }}>Tap the heart on a day to keep it here.</Muted>
      ) : null}
    </View>
  );

  return (
    <KeyboardAvoidingView style={s.screen} behavior="padding" keyboardVerticalOffset={insets.top + 56}>
      <FlatList
        data={past}
        keyExtractor={(p) => p.day}
        contentContainerStyle={[s.content, { paddingBottom: insets.bottom + space(8) }]}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={head}
        onEndReached={() => {
          if (history?.nextBefore) void load(favorites, history.nextBefore);
        }}
        onEndReachedThreshold={0.5}
        renderItem={({ item: p }) => (
          <View style={s.pastCard}>
            <View style={s.pastHead}>
              <View style={{ flex: 1 }}>
                <Text style={s.day}>{formatDate(p.day)}</Text>
                <Text style={s.pastQuestion}>{p.question}</Text>
              </View>
              <KeepButton saved={p.saved} onPress={() => void keep(p.day, !p.saved)} />
            </View>
            <Answer who={name} text={p.theirs} />
            <Answer who="You" text={p.mine} mine />
          </View>
        )}
      />
    </KeyboardAvoidingView>
  );
}

function Answer({ who, text, mine }: { who: string; text: string; mine?: boolean }) {
  return (
    <View style={[s.answerBox, mine ? s.mine : s.theirs]}>
      <Text style={s.who}>{who}</Text>
      <Text style={[s.answer, tallText(text, 16)]}>{text}</Text>
    </View>
  );
}

/** Your partner's answer is there, but closed until you write yours. */
function Locked({ name }: { name: string }) {
  return (
    <View style={[s.answerBox, s.theirs, s.locked]}>
      <Icon name="lock-closed" size={18} color={colors.rose} />
      <View style={{ flex: 1 }}>
        <Text style={s.who}>{name} answered</Text>
        <Text style={s.lockedText}>Write yours to open it</Text>
      </View>
    </View>
  );
}

function KeepButton({ saved, onPress }: { saved: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityState={{ selected: saved }}
      accessibilityLabel={saved ? 'Remove from favorites' : 'Add to favorites'}
      style={({ pressed }) => [s.keep, { transform: [{ scale: pressed ? 0.85 : 1 }] }]}
    >
      <Animated.View key={saved ? 'on' : 'off'} entering={ZoomIn.duration(160)}>
        <Icon name={saved ? 'heart' : 'heart-outline'} size={22} color={saved ? colors.rose : colors.roseSoft} />
      </Animated.View>
    </Pressable>
  );
}

function Tab({ label, count, on, onPress }: { label: string; count: number; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.tab, on && s.tabOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[s.tabText, on && { color: colors.roseDark }]}>
        {label}
        {count ? `  ${count}` : ''}
      </Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(8), backgroundColor: colors.cream },
  content: { padding: space(5), gap: space(3) },
  // The character looks over the top edge of the card.
  card: {
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: space(5),
    paddingTop: space(13),
    marginTop: space(10),
    marginBottom: space(1),
    ...shadow.card,
  },
  face: { position: 'absolute', top: -space(10), width: 88, height: 88 },
  cardHeart: { position: 'absolute', top: space(3), right: space(3) },
  wide: { alignSelf: 'stretch', gap: space(2) },
  today: { fontSize: 13, fontWeight: '700', color: colors.rose },
  question: {
    fontSize: 23,
    lineHeight: 31,
    fontWeight: '800',
    color: colors.ink,
    textAlign: 'center',
    marginTop: space(1.5),
    marginBottom: space(5),
  },
  input: {
    minHeight: 96,
    maxHeight: 200,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.cream,
    padding: space(3.5),
    fontSize: 16,
    lineHeight: 22,
    color: colors.ink,
    textAlignVertical: 'top',
  },
  hint: { fontSize: 13, color: colors.muted, textAlign: 'center', marginTop: space(1) },
  answerBox: { maxWidth: '88%', borderRadius: 20, paddingHorizontal: 15, paddingVertical: 10 },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.blush, borderBottomLeftRadius: 7 },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.mine, borderBottomRightRadius: 7 },
  who: { fontSize: 12, fontWeight: '800', color: colors.roseDark, marginBottom: 1 },
  answer: { fontSize: 16, lineHeight: 22, color: colors.ink },
  locked: { alignSelf: 'stretch', maxWidth: '100%', borderBottomLeftRadius: 20, flexDirection: 'row', alignItems: 'center', gap: space(3) },
  lockedText: { fontSize: 14, color: colors.ink },
  keep: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  tabs: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: radius.pill, backgroundColor: colors.blush, marginTop: space(2) },
  tab: { flex: 1, height: 40, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: colors.white },
  tabText: { fontSize: 14, fontWeight: '700', color: colors.muted },
  pastCard: { backgroundColor: colors.white, borderRadius: radius.lg, padding: space(4), gap: space(2), ...shadow.card },
  pastHead: { flexDirection: 'row', alignItems: 'flex-start', gap: space(2), marginBottom: space(1) },
  day: { fontSize: 12, fontWeight: '700', color: colors.muted },
  pastQuestion: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.ink, marginTop: 2 },
});
