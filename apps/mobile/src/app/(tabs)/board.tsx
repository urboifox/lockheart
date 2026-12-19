import type { Moment } from '@lockheart/shared';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeOut, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DayNote, HAND } from '../../components/BoardCard';
import { Icon } from '../../components/Icon';
import { Button, IconButton, Muted } from '../../components/ui';
import { Whiteboard } from '../../components/Whiteboard';
import { errorMessage } from '../../lib/api';
import { API_URL } from '../../lib/config';
import { takeBoardFocus } from '../../lib/live';
import { moveMoment, refreshMoments, useMoments } from '../../lib/moments';
import { colors, radius, shadow, space, TAB_BAR_SPACE } from '../../lib/theme';
import { toast } from '../../lib/toast';
import { useAuthHeader } from '../../lib/use-auth-header';
import { usePoll } from '../../lib/use-poll';
import { formatDate, sinceDate } from '../../lib/widget-data';

const HEADER = 72;

export default function Board() {
  const insets = useSafeAreaInsets();
  const headers = useAuthHeader();
  const moments = useMoments();
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'board' | 'list'>('board');
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [fitKey, setFitKey] = useState(0);
  const [focusId, setFocusId] = useState<string | null>(null);

  usePoll(() => {
    refreshMoments().then(
      () => setError(null),
      (err) => setError(errorMessage(err)),
    );
  }, 10_000);

  useFocusEffect(
    useCallback(() => {
      const id = takeBoardFocus();
      if (!id) return;
      setView('board');
      setFocusId(id);
    }, []),
  );

  const bottom = insets.bottom + TAB_BAR_SPACE;
  // Fitting everything on screen also keeps clear of the + button.
  const inset = useMemo(() => ({ top: insets.top + HEADER, bottom: bottom + 66 }), [insets.top, bottom]);
  // In the order they were put down, so the last one lies on top.
  const pinned = useMemo(() => (moments ? [...moments].sort((a, b) => a.placedAt.localeCompare(b.placedAt)) : []), [moments]);

  const open = (m: Moment) => router.push({ pathname: '/moment/[id]', params: { id: m.id } });
  const add = () => router.push('/moment/edit');
  const move = (m: Moment, position: { x: number; y: number }) => {
    moveMoment(m, position).catch((err) => toast(errorMessage(err), true));
  };

  const empty = moments?.length === 0;
  return (
    <View style={s.screen} onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      {!moments || !headers || !size ? (
        <View style={s.center}>{error ? <Muted>{error}</Muted> : <ActivityIndicator color={colors.rose} size="large" />}</View>
      ) : empty ? (
        <Animated.View entering={FadeIn.duration(300)} style={s.center}>
          <View style={[s.emptyCard, { transform: [{ rotate: '-4deg' }] }]}>
            <View style={s.emptyPhoto}>
              <Icon name="camera-outline" size={40} color={colors.roseSoft} />
            </View>
            <Text style={s.emptyHand}>our first date</Text>
            <View style={s.emptyPin}>
              <Icon name="heart" size={24} color={colors.rose} />
            </View>
          </View>
          <Text style={s.emptyTitle}>Pin your first memory</Text>
          <Muted style={{ textAlign: 'center', marginBottom: space(4) }}>A photo, a title and the date. It stays here for both of you.</Muted>
          <Button title="Add a memory" icon="add" onPress={add} />
        </Animated.View>
      ) : view === 'board' ? (
        <Animated.View key="board" entering={FadeIn.duration(220)} exiting={FadeOut.duration(120)} style={StyleSheet.absoluteFill}>
          <Whiteboard
            moments={pinned}
            headers={headers}
            size={size}
            inset={inset}
            fitKey={fitKey}
            focusId={focusId}
            onOpen={open}
            onMove={move}
          />
        </Animated.View>
      ) : (
        <FlatList
          data={moments}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ paddingTop: inset.top + space(2), paddingBottom: bottom + 84, paddingHorizontal: space(5), gap: space(2.5) }}
          renderItem={({ item: m, index }) => (
            <Animated.View entering={FadeInDown.delay(Math.min(index, 8) * 35).duration(280)}>
              <Pressable onPress={() => open(m)} style={({ pressed }) => [s.row, { transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
                {m.photo ? (
                  <Image
                    source={{ uri: `${API_URL}/moments/${m.id}/thumb`, headers, cacheKey: `moment-thumb-${m.id}` }}
                    style={s.rowPhoto}
                    contentFit="cover"
                    transition={150}
                    recyclingKey={m.id}
                  />
                ) : (
                  <View style={s.rowPhoto}>
                    <DayNote date={m.date} tint={colors.blush} size={60} />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={s.rowTitle} numberOfLines={2}>
                    {m.title}
                  </Text>
                  <Text style={s.rowDate}>
                    {formatDate(m.date)} · {sinceDate(m.date)}
                  </Text>
                </View>
                <Icon name="chevron-forward" size={18} color={colors.roseSoft} />
              </Pressable>
            </Animated.View>
          )}
        />
      )}

      <View style={[s.header, { paddingTop: insets.top + space(3), backgroundColor: view === 'list' && !empty ? colors.cream : 'transparent' }]} pointerEvents="box-none">
        <View style={view === 'board' && !!moments && !empty && s.titlePill} pointerEvents="none">
          <Text style={s.title}>Our board</Text>
        </View>
        {moments && !empty ? (
          <View style={s.headerActions}>
            {view === 'board' ? <IconButton icon="scan-outline" label="Show everything" onPress={() => setFitKey((k) => k + 1)} /> : null}
            <IconButton
              icon={view === 'board' ? 'list' : 'albums-outline'}
              label={view === 'board' ? 'Show as a list' : 'Show the board'}
              onPress={() => setView(view === 'board' ? 'list' : 'board')}
            />
          </View>
        ) : null}
      </View>

      {moments && !empty ? (
        <Animated.View entering={ZoomIn.delay(150).duration(240)} style={[s.fab, { bottom: bottom + space(4) }]}>
          <Pressable onPress={add} style={({ pressed }) => [s.fabButton, { transform: [{ scale: pressed ? 0.92 : 1 }] }]} accessibilityLabel="Add a memory">
            <Icon name="add" size={30} color={colors.white} />
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(8) },
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space(6),
    paddingBottom: space(2),
  },
  headerActions: { flexDirection: 'row', gap: space(2) },
  title: { fontSize: 26, lineHeight: 46, fontWeight: '800', color: colors.ink },
  // Photos slide under the title, so it needs its own background there.
  titlePill: { marginLeft: -space(3), paddingHorizontal: space(3), borderRadius: radius.pill, backgroundColor: 'rgba(255,247,248,0.88)' },
  fab: { position: 'absolute', right: space(5) },
  fabButton: { width: 58, height: 58, borderRadius: 29, backgroundColor: colors.rose, alignItems: 'center', justifyContent: 'center', ...shadow.float },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(3.5),
    padding: space(3),
    borderRadius: radius.lg,
    backgroundColor: colors.white,
    ...shadow.card,
  },
  rowPhoto: { width: 60, height: 60, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.blush },
  rowTitle: { fontSize: 16, fontWeight: '800', color: colors.ink },
  rowDate: { fontSize: 13, color: colors.muted, marginTop: 2 },
  emptyCard: { padding: 12, paddingBottom: 10, borderRadius: 4, backgroundColor: colors.white, elevation: 5, shadowColor: '#3A1F2A', alignItems: 'center' },
  emptyPhoto: { width: 150, height: 140, borderRadius: 2, backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' },
  emptyHand: { fontFamily: HAND, fontSize: 21, color: colors.ink, marginTop: 8 },
  emptyPin: { position: 'absolute', top: -11 },
  emptyTitle: { fontSize: 20, fontWeight: '800', color: colors.ink, marginTop: space(8), marginBottom: space(1.5) },
});
