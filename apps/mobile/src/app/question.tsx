import { ANSWER_MAX, type DailyQuestion, type PastQuestion } from '@lockheart/shared';
import { Image } from 'expo-image';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { toIsoDate } from '../components/CalendarSheet';
import { Button, Muted } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { STATUS_ICONS } from '../lib/status';
import { colors, radius, shadow, space } from '../lib/theme';
import { toast } from '../lib/toast';
import { useCouple } from '../lib/use-couple';
import { usePoll } from '../lib/use-poll';
import { formatDate } from '../lib/widget-data';

/** One question a day. Your partner's answer shows once you have answered too. */
export default function Question() {
  const insets = useSafeAreaInsets();
  const { couple } = useCouple();
  const name = couple?.partner ? (couple.partner.displayName ?? couple.partner.username) : 'Your love';
  const [today, setToday] = useState<DailyQuestion | null>(null);
  const [past, setPast] = useState<PastQuestion[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  usePoll(() => {
    Promise.all([api.question(toIsoDate(new Date())), api.pastQuestions()]).then(
      ([q, p]) => {
        setToday(q);
        setPast(p.items.filter((x) => x.day !== q.day));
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

  const both = today.mine != null && today.theirs != null;
  const writing = !both && (today.mine == null || editing);

  return (
    <KeyboardAvoidingView style={s.screen} behavior="padding" keyboardVerticalOffset={insets.top + 56}>
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + space(8) }]} keyboardShouldPersistTaps="handled">
        <Animated.View key={today.day} entering={FadeInDown.duration(360)} style={s.card}>
          <Image source={both ? STATUS_ICONS.overjoyed : STATUS_ICONS.happy} style={s.face} />
          <Text style={s.question}>{today.question}</Text>

          {both ? (
            <Animated.View entering={FadeIn.duration(400)} style={{ alignSelf: 'stretch' }}>
              <Answers name={name} theirs={today.theirs!} mine={today.mine!} />
            </Animated.View>
          ) : writing ? (
            <View style={{ alignSelf: 'stretch' }}>
              <TextInput
                value={text}
                onChangeText={setText}
                multiline
                maxLength={ANSWER_MAX}
                placeholder="Your answer"
                placeholderTextColor={colors.muted}
                style={s.input}
              />
              <Button
                title={editing ? 'Save' : 'Answer'}
                icon="heart"
                onPress={() => void save()}
                loading={saving}
                disabled={!text.trim()}
              />
              <Text style={s.hint}>
                {today.partnerAnswered
                  ? `${name} already answered. Write yours to see it.`
                  : 'You’ll see each other’s answer once you’ve both written one.'}
              </Text>
            </View>
          ) : (
            <View style={{ alignSelf: 'stretch' }}>
              <View style={[s.bubble, s.mine]}>
                <Text style={[s.answer, { color: colors.white }]}>{today.mine}</Text>
              </View>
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

        {past.length ? <Text style={s.section}>Earlier</Text> : null}
        {past.map((p) => (
          <View key={p.day} style={s.pastCard}>
            <Text style={s.day}>{formatDate(p.day)}</Text>
            <Text style={s.pastQuestion}>{p.question}</Text>
            <Answers name={name} theirs={p.theirs} mine={p.mine} />
          </View>
        ))}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Answers({ name, theirs, mine }: { name: string; theirs: string; mine: string }) {
  return (
    <View>
      <Text style={s.who}>{name}</Text>
      <View style={[s.bubble, s.theirs]}>
        <Text style={s.answer}>{theirs}</Text>
      </View>
      <Text style={[s.who, { alignSelf: 'flex-end' }]}>You</Text>
      <View style={[s.bubble, s.mine]}>
        <Text style={[s.answer, { color: colors.white }]}>{mine}</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(8), backgroundColor: colors.cream },
  content: { padding: space(5), gap: space(3) },
  card: { alignItems: 'center', backgroundColor: colors.white, borderRadius: radius.lg, padding: space(5), ...shadow.card },
  face: { width: 84, height: 84 },
  question: {
    fontSize: 22,
    lineHeight: 30,
    fontWeight: '800',
    color: colors.ink,
    textAlign: 'center',
    marginTop: space(2),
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
    marginBottom: space(2),
  },
  hint: { fontSize: 13, color: colors.muted, textAlign: 'center', marginTop: space(2) },
  who: { fontSize: 12, fontWeight: '700', color: colors.muted, marginTop: space(2), marginBottom: 4, marginHorizontal: space(2) },
  bubble: { maxWidth: '88%', borderRadius: 20, paddingHorizontal: 15, paddingVertical: 10 },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.blush },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.rose },
  answer: { fontSize: 16, lineHeight: 22, color: colors.ink },
  section: { fontSize: 14, fontWeight: '800', color: colors.muted, marginTop: space(3), marginLeft: space(1) },
  pastCard: { backgroundColor: colors.white, borderRadius: radius.lg, padding: space(4), ...shadow.card },
  day: { fontSize: 12, fontWeight: '700', color: colors.muted },
  pastQuestion: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.ink, marginTop: 2 },
});
