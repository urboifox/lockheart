import type { Drawing } from '@lockheart/shared';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { Icon } from '../components/Icon';
import { Muted } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { API_URL } from '../lib/config';
import { formatCard, formatOpens, formatWhen } from '../lib/format';
import { colors, radius } from '../lib/theme';
import { useAuthHeader } from '../lib/use-auth-header';

const COLS = 3;
const GAP = 8;
const initialOf = (name: string | null | undefined) => (Array.from(name?.trim() ?? '')[0] ?? '♥').toUpperCase();

export default function History() {
  const headers = useAuthHeader();
  const { width } = useWindowDimensions();
  const tile = (width - GAP * (COLS + 1)) / COLS;
  const [items, setItems] = useState<Drawing[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadingMore = useRef(false);

  const loadFirst = useCallback(async () => {
    try {
      const page = await api.drawings();
      setItems(page.items);
      setCursor(page.nextCursor);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Reload on focus so deletions in the viewer show up.
  useFocusEffect(
    useCallback(() => {
      void loadFirst();
    }, [loadFirst]),
  );

  const loadMore = async () => {
    if (!cursor || loadingMore.current) return;
    loadingMore.current = true;
    try {
      const page = await api.drawings(cursor);
      setItems((prev) => [...prev, ...page.items.filter((d) => !prev.some((p) => p.id === d.id))]);
      setCursor(page.nextCursor);
    } catch {
      // Try again on the next scroll.
    } finally {
      loadingMore.current = false;
    }
  };

  if (loading || !headers) {
    return (
      <View style={s.center}>
        <ActivityIndicator color={colors.rose} size="large" />
      </View>
    );
  }

  return (
    <FlatList
      style={{ backgroundColor: colors.cream }}
      contentContainerStyle={{ padding: GAP / 2, flexGrow: 1 }}
      data={items}
      keyExtractor={(d) => d.id}
      numColumns={COLS}
      onEndReached={loadMore}
      onEndReachedThreshold={0.6}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void loadFirst();
      }}
      ListEmptyComponent={
        <Animated.View entering={FadeIn.duration(300)} style={s.center}>
          <View style={s.emptyIcon}>
            <Icon name="brush" size={34} color={colors.rose} />
          </View>
          <Muted style={{ textAlign: 'center', marginTop: 12 }}>{error ?? 'No drawings yet. Send the first one!'}</Muted>
        </Animated.View>
      }
      ListFooterComponent={cursor ? <ActivityIndicator color={colors.rose} style={{ margin: 16 }} /> : undefined}
      renderItem={({ item, index }) => (
        <Animated.View entering={FadeInDown.delay(Math.min(index, 11) * 35).duration(300)}>
          <Pressable
            accessibilityLabel={
              item.opensAt
                ? `Opens ${formatOpens(item.opensAt)}`
                : `From ${item.fromMe ? 'you' : (item.senderName ?? 'them')}, ${formatWhen(item.createdAt)}`
            }
            onPress={() => router.push({ pathname: '/drawing/[id]', params: { id: item.id } })}
            style={({ pressed }) => [
              s.tile,
              { width: tile, height: tile * 1.6, margin: GAP / 2, transform: [{ scale: pressed ? 0.96 : 1 }] },
            ]}
          >
            <Image
              source={{ uri: `${API_URL}/drawings/${item.id}/thumb`, headers, cacheKey: `thumb-${item.id}` }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              transition={150}
              recyclingKey={item.id}
            />
            {item.loved ? (
              <View style={s.loved} accessibilityLabel="Loved">
                <Icon name="heart" size={14} color={colors.rose} />
              </View>
            ) : null}
            <View style={s.when}>
              <View style={[s.who, !item.opensAt && item.fromMe && s.me]}>
                {item.opensAt ? (
                  <Icon name="time" size={13} color={colors.white} />
                ) : (
                  <Text style={[s.initial, item.fromMe && { color: colors.roseDark }]}>
                    {item.fromMe ? 'You' : initialOf(item.senderName)}
                  </Text>
                )}
              </View>
              <Text style={s.date} numberOfLines={1}>
                {formatCard(item.opensAt ?? item.createdAt)}
              </Text>
            </View>
          </Pressable>
        </Animated.View>
      )}
    />
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, backgroundColor: colors.cream },
  emptyIcon: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' },
  tile: { borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.white },
  loved: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // One small pill on the picture: who it's from, and when.
  when: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    maxWidth: '92%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    padding: 3,
    paddingRight: 9,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.94)',
  },
  who: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.rose,
  },
  me: { backgroundColor: colors.blush },
  initial: { fontSize: 10.5, lineHeight: 14, fontWeight: '800', color: colors.white, includeFontPadding: false },
  date: { flexShrink: 1, fontSize: 11.5, lineHeight: 15, fontWeight: '700', color: colors.ink, includeFontPadding: false },
});
