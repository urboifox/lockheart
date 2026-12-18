import type { Drawing } from '@lockheart/shared';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { HeartButton } from '../components/HeartButton';
import { Icon, type IconName } from '../components/Icon';
import { Button, IconButton, Screen } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { API_URL } from '../lib/config';
import { colors, radius, shadow, space } from '../lib/theme';
import { useAuthHeader } from '../lib/use-auth-header';
import { useCouple } from '../lib/use-couple';
import { daysTogether, daysUntilLocal, formatDistance } from '../lib/widget-data';

export default function Home() {
  const { me } = useAuth();
  const { couple } = useCouple();
  const headers = useAuthHeader();
  const [recent, setRecent] = useState<Drawing[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      api
        .drawings()
        .then((p) => setRecent(p.items.slice(0, 3)))
        .catch(() => {});
    }, []),
  );

  const partnerName = couple?.partner ? (couple.partner.displayName ?? couple.partner.username) : 'your love';
  const together = couple?.togetherSince ? daysTogether(couple.togetherSince) : null;
  const days = couple?.countdown.date ? daysUntilLocal(couple.countdown.date) : null;
  const goSettings = () => router.push('/settings');

  return (
    <Screen>
      <Animated.View entering={FadeInDown.duration(400)} style={s.header}>
        <View style={{ flexShrink: 1 }}>
          <Text style={s.hello}>Hi {me?.displayName ?? me?.username}</Text>
          <Text style={s.title} numberOfLines={1}>
            You & {partnerName}
          </Text>
        </View>
        <IconButton icon="settings-outline" label="Settings" onPress={goSettings} />
      </Animated.View>

      <View style={s.stats}>
        <Stat
          i={0}
          icon="heart"
          big={together == null ? '—' : together.toLocaleString()}
          small={together == null ? 'Add your date' : together === 1 ? 'day together' : 'days together'}
          onPress={goSettings}
        />
        <Stat
          i={1}
          icon="calendar"
          big={days == null ? '—' : days === 0 ? 'Today' : String(Math.abs(days))}
          small={
            days == null
              ? 'Set a countdown'
              : days >= 0
                ? `${days === 1 ? 'day' : 'days'} to ${couple?.countdown.label || 'our date'}`
                : `days since ${couple?.countdown.label || 'our date'}`
          }
          onPress={goSettings}
        />
        <Stat i={2} icon="location" big={formatDistance(couple?.distanceKm ?? null)} small={couple?.distanceKm == null ? 'distance soon' : 'apart'} />
      </View>

      <Animated.View entering={FadeInDown.delay(180).duration(450)}>
        <HeartButton onSend={() => api.tap().then(() => {})} partnerName={partnerName} />
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(260).duration(450)}>
        <Button title="Draw something" icon="brush" onPress={() => router.push('/draw')} big />
      </Animated.View>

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
    </Screen>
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
        <Text style={s.statSmall} numberOfLines={2}>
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
  stat: { backgroundColor: colors.white, borderRadius: radius.lg, paddingVertical: space(3.5), paddingHorizontal: space(2.5), alignItems: 'center', minHeight: 112, ...shadow.card },
  statBig: { fontSize: 22, fontWeight: '800', color: colors.ink, marginTop: space(1.5) },
  statSmall: { fontSize: 12, color: colors.muted, textAlign: 'center', marginTop: 2, lineHeight: 16 },
  drawings: { marginTop: space(3), backgroundColor: colors.white, borderRadius: radius.lg, padding: space(4), ...shadow.card },
  drawingsHead: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  drawingsIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' },
  drawingsTitle: { fontSize: 17, fontWeight: '800', color: colors.ink },
  drawingsSub: { fontSize: 13, color: colors.muted, marginTop: 1 },
  thumbs: { flexDirection: 'row', gap: space(2), marginTop: space(3.5) },
  thumb: { flex: 1, aspectRatio: 0.75, borderRadius: radius.md, backgroundColor: colors.blush },
  thumbEmpty: { backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.line, borderStyle: 'dashed' },
});
