import { JAR_SIZE, type DailyQuestion, type Drawing, type Jar, type Status, type StatusId, type Todo } from '@lockheart/shared';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { BatteryNote } from '../../components/BatteryNote';
import { toIsoDate } from '../../components/CalendarSheet';
import { useDialog } from '../../components/Dialog';
import { HeartButton } from '../../components/HeartButton';
import { Icon, type IconName } from '../../components/Icon';
import { StatusCard, StatusPicker } from '../../components/StatusCard';
import { Button, IconButton, Screen } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { API_URL } from '../../lib/config';
import { useLive } from '../../lib/live';
import { colors, radius, shadow, space } from '../../lib/theme';
import { toast } from '../../lib/toast';
import { useAuthHeader } from '../../lib/use-auth-header';
import { useCouple } from '../../lib/use-couple';
import { daysTogether, daysUntilLocal, formatDistance, isTogether } from '../../lib/widget-data';

export default function Home() {
  const { me } = useAuth();
  const { couple } = useCouple();
  const headers = useAuthHeader();
  const dialog = useDialog();
  const live = useLive();
  const [recent, setRecent] = useState<Drawing[] | null>(null);
  const [todos, setTodos] = useState<Todo[] | null>(null);
  const [question, setQuestion] = useState<DailyQuestion | null>(null);
  const [jar, setJar] = useState<Jar | null>(null);
  // Your status right after you change it, until the next visit brings the saved one.
  const [picked, setPicked] = useState<{ status: Status | null } | null>(null);

  useFocusEffect(
    useCallback(() => {
      api
        .drawings()
        .then((p) => setRecent(p.items.slice(0, 3)))
        .catch(() => {});
      api
        .question(toIsoDate(new Date()))
        .then(setQuestion)
        .catch(() => {});
      api
        .jar()
        .then(setJar)
        .catch(() => {});
      api
        .todos()
        .then((r) => setTodos(r.items.filter((t) => !t.doneAt)))
        .catch(() => {});
    }, []),
  );

  const partnerName = couple?.partner ? (couple.partner.displayName ?? couple.partner.username) : 'your love';
  const together = couple?.togetherSince ? daysTogether(couple.togetherSince) : null;
  const days = couple?.countdown.date ? daysUntilLocal(couple.countdown.date) : null;
  const mine = picked ? picked.status : (couple?.myStatus ?? null);
  const partnerStatus = live.partnerStatus === undefined ? (couple?.partner?.status ?? null) : live.partnerStatus;

  const changeStatus = async () => {
    const choice = await dialog.sheet<StatusId | 'clear'>(({ done }) => <StatusPicker current={mine?.id ?? null} onPick={done} />);
    if (!choice) return;
    const before = mine;
    const id = choice === 'clear' ? null : choice;
    setPicked({ status: id ? { id, at: new Date().toISOString() } : null });
    try {
      setPicked(await api.setStatus(id));
    } catch (err) {
      setPicked({ status: before });
      toast(errorMessage(err), true);
    }
  };

  const goSettings = () => router.push('/settings');

  return (
    <Screen tabs>
      <Animated.View entering={FadeInDown.duration(400)} style={s.header}>
        <View style={{ flexShrink: 1 }}>
          <Text style={s.hello}>Hi {me?.displayName ?? me?.username}</Text>
          <Text style={s.title} numberOfLines={1}>
            You & {partnerName}
          </Text>
        </View>
        <IconButton icon="settings-outline" label="Settings" onPress={goSettings} />
      </Animated.View>

      <BatteryNote />

      <View style={s.stats}>
        <Stat
          i={0}
          icon="heart"
          big={together == null ? '—' : together.toLocaleString()}
          small={together == null ? 'add date' : 'together'}
          onPress={goSettings}
        />
        <Stat
          i={1}
          icon="calendar"
          big={days == null ? '—' : days === 0 ? 'Today' : String(Math.abs(days))}
          small={countdownSmall(days, couple?.countdown.label ?? null)}
          onPress={goSettings}
        />
        <Stat
          i={2}
          icon={isTogether(couple?.distanceKm ?? null) ? 'heart-circle' : 'location'}
          big={isTogether(couple?.distanceKm ?? null) ? 'Together' : formatDistance(couple?.distanceKm ?? null)}
          small="distance"
        />
      </View>

      <Animated.View entering={FadeInDown.delay(150).duration(420)}>
        <StatusCard
          partnerName={partnerName}
          partner={partnerStatus}
          mine={mine}
          onPressMine={() => void changeStatus()}
          onPressPartner={() => router.navigate('/chat')}
        />
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(180).duration(450)}>
        <HeartButton onSend={() => api.tap().then(() => {})} partnerName={partnerName} />
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(260).duration(450)}>
        <Button title="Draw something" icon="brush" onPress={() => router.push('/draw')} big />
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(300).duration(450)} style={s.pair}>
        <Small icon="finger-print" title="Thumb kiss" sub="Touch from afar" onPress={() => router.push('/kiss')} />
        <Small
          icon="heart-half"
          title="Love jar"
          sub={!jar ? ' ' : jar.hearts >= JAR_SIZE ? 'Full! Open it' : `${jar.hearts} of ${JAR_SIZE} hearts`}
          strong={!!jar && jar.hearts >= JAR_SIZE}
          onPress={() => router.push('/jar')}
        />
      </Animated.View>

      {question ? (
        <Animated.View entering={FadeInDown.duration(380)}>
          <Pressable
            onPress={() => router.push('/question')}
            style={({ pressed }) => [s.drawings, { transform: [{ scale: pressed ? 0.98 : 1 }] }]}
            accessibilityRole="button"
            accessibilityLabel="Question of the day"
          >
            <View style={s.drawingsHead}>
              <View style={s.drawingsIcon}>
                <Icon name="chatbubble-ellipses" size={20} color={colors.rose} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.drawingsTitle}>Question of the day</Text>
                <Text style={[s.drawingsSub, question.partnerAnswered && question.mine == null && s.waiting]} numberOfLines={1}>
                  {question.mine != null
                    ? question.partnerAnswered
                      ? 'You’ve both answered'
                      : `Waiting for ${partnerName}`
                    : question.partnerAnswered
                      ? `${partnerName} answered, your turn`
                      : 'Tap to answer'}
                </Text>
              </View>
              <Icon name="chevron-forward" size={20} color={colors.muted} />
            </View>
          </Pressable>
        </Animated.View>
      ) : null}

      <Animated.View entering={FadeInDown.delay(340).duration(450)}>
        <Pressable
          onPress={() => router.push('/history')}
          style={({ pressed }) => [s.drawings, { transform: [{ scale: pressed ? 0.98 : 1 }] }]}
          accessibilityRole="button"
          accessibilityLabel="Our drawings"
        >
          <View style={s.drawingsHead}>
            <View style={s.drawingsIcon}>
              <Icon name="images" size={20} color={colors.rose} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.drawingsTitle}>Our drawings</Text>
              <Text style={s.drawingsSub}>
                {recent == null ? ' ' : recent.length ? 'Everything you’ve sent each other' : 'Nothing yet, send the first one'}
              </Text>
            </View>
            <Icon name="chevron-forward" size={20} color={colors.muted} />
          </View>
          {recent && recent.length > 0 && headers ? (
            <View style={s.thumbs}>
              {recent.map((d) => (
                <Image
                  key={d.id}
                  source={{ uri: `${API_URL}/drawings/${d.id}/thumb`, headers, cacheKey: `thumb-${d.id}` }}
                  style={s.thumb}
                  contentFit="cover"
                  transition={200}
                />
              ))}
              {Array.from({ length: 3 - recent.length }, (_, i) => (
                <View key={`empty-${i}`} style={[s.thumb, s.thumbEmpty]} />
              ))}
            </View>
          ) : null}
        </Pressable>
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(400).duration(450)}>
        <Pressable
          onPress={() => router.push('/list')}
          style={({ pressed }) => [s.drawings, { transform: [{ scale: pressed ? 0.98 : 1 }] }]}
          accessibilityRole="button"
          accessibilityLabel="Things to do together"
        >
          <View style={s.drawingsHead}>
            <View style={s.drawingsIcon}>
              <Icon name="checkmark-done" size={20} color={colors.rose} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.drawingsTitle}>Things to do together</Text>
              <Text style={s.drawingsSub} numberOfLines={1}>
                {todos == null ? ' ' : todos[0] ? `Next: ${todos[0].title}` : 'Plans, wishes, little adventures'}
              </Text>
            </View>
            {todos?.length ? (
              <View style={s.count}>
                <Text style={s.countText}>{todos.length}</Text>
              </View>
            ) : null}
            <Icon name="chevron-forward" size={20} color={colors.muted} />
          </View>
        </Pressable>
      </Animated.View>
    </Screen>
  );
}

/** Under the countdown number: your own words, "since …" once the day has passed. */
function countdownSmall(days: number | null, label: string | null): string {
  if (days == null) return 'countdown';
  if (days >= 0) return label || (days === 0 ? 'today' : 'days left');
  return label ? `since ${label}` : 'days since';
}

function Small({ icon, title, sub, strong, onPress }: { icon: IconName; title: string; sub: string; strong?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.small, { transform: [{ scale: pressed ? 0.97 : 1 }] }]}
      accessibilityRole="button"
      accessibilityLabel={title}
    >
      <View style={s.drawingsIcon}>
        <Icon name={icon} size={20} color={colors.rose} />
      </View>
      <Text style={[s.drawingsTitle, { marginTop: space(2.5) }]}>{title}</Text>
      <Text style={[s.drawingsSub, strong && s.waiting]} numberOfLines={1}>
        {sub}
      </Text>
    </Pressable>
  );
}

function Stat({ i, icon, big, small, onPress }: { i: number; icon: IconName; big: string; small: string; onPress?: () => void }) {
  return (
    <Animated.View entering={FadeInDown.delay(60 + i * 60).duration(400)} style={{ flex: 1 }}>
      <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.stat, { transform: [{ scale: pressed ? 0.96 : 1 }] }]}>
        <Icon name={icon} size={18} color={colors.rose} />
        <Text style={s.statBig} numberOfLines={1} adjustsFontSizeToFit>
          {big}
        </Text>
        <Text style={s.statSmall} numberOfLines={1}>
          {small}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space(5), gap: space(3) },
  hello: { fontSize: 15, color: colors.muted, fontWeight: '600' },
  title: { fontSize: 26, fontWeight: '800', color: colors.ink },
  stats: { flexDirection: 'row', gap: space(2.5) },
  stat: { backgroundColor: colors.white, borderRadius: radius.lg, paddingVertical: space(3.5), paddingHorizontal: space(2.5), alignItems: 'center', height: 104, ...shadow.card },
  statBig: { fontSize: 22, fontWeight: '800', color: colors.ink, marginTop: space(1.5) },
  statSmall: { fontSize: 12, color: colors.muted, textAlign: 'center', marginTop: 2, lineHeight: 16 },
  drawings: { marginTop: space(3), backgroundColor: colors.white, borderRadius: radius.lg, padding: space(4), ...shadow.card },
  pair: { flexDirection: 'row', gap: space(3), marginTop: space(3) },
  small: { flex: 1, backgroundColor: colors.white, borderRadius: radius.lg, padding: space(4), ...shadow.card },
  drawingsHead: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  drawingsIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' },
  drawingsTitle: { fontSize: 17, fontWeight: '800', color: colors.ink },
  drawingsSub: { fontSize: 13, color: colors.muted, marginTop: 1 },
  waiting: { color: colors.roseDark, fontWeight: '700' },
  count: { minWidth: 26, height: 26, borderRadius: 13, paddingHorizontal: space(2), backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' },
  countText: { fontSize: 13, fontWeight: '800', color: colors.roseDark },
  thumbs: { flexDirection: 'row', gap: space(2), marginTop: space(3.5) },
  thumb: { flex: 1, aspectRatio: 0.75, borderRadius: radius.md, backgroundColor: colors.blush },
  thumbEmpty: { backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.line, borderStyle: 'dashed' },
});
