import type { DailyQuestion, Drawing, Status, StatusId, Todo } from '@lockheart/shared';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Picture } from '../../components/Picture';
import { BatteryNote } from '../../components/BatteryNote';
import { toIsoDate } from '../../components/CalendarSheet';
import { useDialog } from '../../components/Dialog';
import { HeartButton } from '../../components/HeartButton';
import { Icon, type IconName } from '../../components/Icon';
import { JarButton } from '../../components/JarButton';
import { KeyNote } from '../../components/KeyNote';
import { StatusCard, StatusPicker, TogetherToo } from '../../components/StatusCard';
import { Button, IconButton, Screen } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useLive } from '../../lib/live';
import { colors, radius, shadow, space, TAB_BAR_SPACE } from '../../lib/theme';
import { toast } from '../../lib/toast';
import { useCouple } from '../../lib/use-couple';
import { daysTogether, daysUntilLocal, formatDistance, isTogether } from '../../lib/widget-data';
import { Press } from '../../components/Press';

export default function Home() {
  const { me } = useAuth();
  const { couple } = useCouple();
  const dialog = useDialog();
  const live = useLive();
  const insets = useSafeAreaInsets();
  // The chat is the biggest page: built quietly once home is there, it opens at once.
  useEffect(() => {
    const timer = setTimeout(() => router.prefetch('/chat'), 1200);
    return () => clearTimeout(timer);
  }, []);
  const [recent, setRecent] = useState<Drawing[] | null>(null);
  const [todos, setTodos] = useState<Todo[] | null>(null);
  const [question, setQuestion] = useState<DailyQuestion | null>(null);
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
    if (choice) await setStatus(choice === 'clear' ? null : choice);
  };
  const setStatus = async (id: StatusId | null) => {
    const before = mine;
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
    <>
      <Screen tabs>
        <Animated.View entering={FadeInDown.duration(400)} style={s.header}>
          <View style={{ flexShrink: 1 }}>
            <Text style={s.hello}>Hi {me?.displayName ?? me?.username}</Text>
            <Text style={s.title} numberOfLines={1}>
              You & {partnerName}
            </Text>
          </View>
          <View style={s.corner}>
            {live.jar ? <JarButton hearts={live.jar.hearts} onPress={() => router.push('/jar')} /> : null}
            <IconButton icon="settings-outline" label="Settings" onPress={goSettings} />
          </View>
        </Animated.View>

        <BatteryNote />
        <KeyNote partner={partnerName} />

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
          {partnerStatus?.id === 'together' && couple && mine?.id !== 'together' ? (
            <TogetherToo name={partnerName} onPress={() => void setStatus('together')} />
          ) : null}
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(180).duration(450)}>
          <HeartButton onSend={() => api.tap().then(() => {})} partnerName={partnerName} />
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(260).duration(450)} style={s.pair}>
          <Button title="Draw" icon="brush" onPress={() => router.push('/draw')} style={s.half} big />
          <Button title="Touch" icon="finger-print" onPress={() => router.push('/kiss')} variant="secondary" style={s.half} big />
        </Animated.View>

        {question ? (
          <Animated.View entering={FadeInDown.duration(380)}>
            <Press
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
            </Press>
          </Animated.View>
        ) : null}

        <Animated.View entering={FadeInDown.delay(340).duration(450)}>
          <Press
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
            {recent && recent.length > 0 ? (
              <View style={s.thumbs}>
                {recent.map((d) => (
                  <Picture key={d.id} of="drawings" id={d.id} size="thumb" style={s.thumb} contentFit="cover" transition={200} />
                ))}
                {Array.from({ length: 3 - recent.length }, (_, i) => (
                  <View key={`empty-${i}`} style={[s.thumb, s.thumbEmpty]} />
                ))}
              </View>
            ) : null}
          </Press>
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(400).duration(450)}>
          <Press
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
          </Press>
        </Animated.View>
      </Screen>
      {/* Cards melt away before they reach the tab bar; right above it they looked like a second one. */}
      <View style={[s.fade, { height: insets.bottom + TAB_BAR_SPACE + FADE }]} pointerEvents="none" />
    </>
  );
}

/** Under the countdown number: your own words, "since …" once the day has passed. */
function countdownSmall(days: number | null, label: string | null): string {
  if (days == null) return 'countdown';
  if (days >= 0) return label || (days === 0 ? 'today' : 'days left');
  return label ? `since ${label}` : 'days since';
}

function Stat({ i, icon, big, small, onPress }: { i: number; icon: IconName; big: string; small: string; onPress?: () => void }) {
  return (
    <Animated.View entering={FadeInDown.delay(60 + i * 60).duration(400)} style={{ flex: 1 }}>
      <Press onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.stat, { transform: [{ scale: pressed ? 0.96 : 1 }] }]}>
        <Icon name={icon} size={18} color={colors.rose} />
        <Text style={s.statBig} numberOfLines={1} adjustsFontSizeToFit>
          {big}
        </Text>
        <Text style={s.statSmall} numberOfLines={1}>
          {small}
        </Text>
      </Press>
    </Animated.View>
  );
}

/** How far above the tab bar the page starts to fade. */
const FADE = 30;

const s = StyleSheet.create({
  fade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    // From see-through cream: plain `transparent` would fade through gray.
    backgroundImage: `linear-gradient(to bottom, ${colors.cream}00 0px, ${colors.cream}F0 ${FADE}px, ${colors.cream} ${FADE + 20}px)`,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space(5), gap: space(3) },
  hello: { fontSize: 15, color: colors.muted, fontWeight: '600' },
  title: { fontSize: 26, fontWeight: '800', color: colors.ink },
  stats: { flexDirection: 'row', gap: space(2.5) },
  stat: {
    overflow: 'hidden',
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    paddingVertical: space(3.5),
    paddingHorizontal: space(2.5),
    alignItems: 'center',
    height: 104,
    ...shadow.card,
  },
  statBig: { fontSize: 22, fontWeight: '800', color: colors.ink, marginTop: space(1.5) },
  statSmall: { fontSize: 12, color: colors.muted, textAlign: 'center', marginTop: 2, lineHeight: 16 },
  drawings: {
    overflow: 'hidden',
    marginTop: space(3),
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: space(4),
    ...shadow.card,
  },
  corner: { flexDirection: 'row', gap: space(2.5) },
  pair: { flexDirection: 'row', gap: space(3) },
  half: { flex: 1, paddingHorizontal: space(2) },
  drawingsHead: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  drawingsIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' },
  drawingsTitle: { fontSize: 17, fontWeight: '800', color: colors.ink },
  drawingsSub: { fontSize: 13, color: colors.muted, marginTop: 1 },
  waiting: { color: colors.roseDark, fontWeight: '700' },
  count: {
    minWidth: 26,
    height: 26,
    borderRadius: 13,
    paddingHorizontal: space(2),
    backgroundColor: colors.blush,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: { fontSize: 13, fontWeight: '800', color: colors.roseDark },
  thumbs: { flexDirection: 'row', gap: space(2), marginTop: space(3.5) },
  thumb: { flex: 1, aspectRatio: 0.75, borderRadius: radius.md, backgroundColor: colors.blush },
  thumbEmpty: { backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.line, borderStyle: 'dashed' },
});
