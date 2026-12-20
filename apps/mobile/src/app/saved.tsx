import type { Message } from '@lockheart/shared';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePauseOnLeave, VoiceBubble } from '../components/VoiceBubble';
import { LinkedText } from '../components/LinkedText';
import { Icon } from '../components/Icon';
import { Muted } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { API_URL } from '../lib/config';
import { formatDay, formatTime } from '../lib/format';
import { tallText } from '../lib/tall-text';
import { colors, radius, shadow, space } from '../lib/theme';
import { toast } from '../lib/toast';
import { useAuthHeader } from '../lib/use-auth-header';
import { useCouple } from '../lib/use-couple';

const PHOTO_MAX = { width: 240, height: 280 };

/** The messages you kept from the chat, the last one saved first. Only you see this list. */
export default function SavedMessages() {
  usePauseOnLeave();
  const insets = useSafeAreaInsets();
  const headers = useAuthHeader();
  const { couple } = useCouple();
  const name = couple?.partner ? (couple.partner.displayName ?? couple.partner.username) : ' ';
  const [items, setItems] = useState<Message[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loading = useRef(false);

  useFocusEffect(
    useCallback(() => {
      api
        .savedMessages()
        .then((page) => {
          setItems(page.items);
          setCursor(page.nextCursor);
          setError(null);
        })
        .catch((err) => setError(errorMessage(err)));
    }, []),
  );

  const loadMore = async () => {
    if (!cursor || loading.current) return;
    loading.current = true;
    try {
      const page = await api.savedMessages(cursor);
      setItems((prev) => [...(prev ?? []), ...page.items.filter((m) => !prev?.some((p) => p.id === m.id))]);
      setCursor(page.nextCursor);
    } catch {
      // Try again on the next scroll.
    } finally {
      loading.current = false;
    }
  };

  const remove = async (m: Message) => {
    const before = items;
    setItems((prev) => prev?.filter((x) => x.id !== m.id) ?? null);
    try {
      await api.saveMessage(m.id, false);
    } catch (err) {
      setItems(before);
      toast(errorMessage(err), true);
    }
  };

  if (!items || !headers) {
    return <View style={s.center}>{error ? <Muted>{error}</Muted> : <ActivityIndicator color={colors.rose} size="large" />}</View>;
  }
  if (!items.length) {
    return (
      <View style={s.center}>
        <Icon name="bookmarks-outline" size={52} color={colors.roseSoft} />
        <Text style={s.emptyTitle}>Nothing saved yet</Text>
        <Muted style={{ textAlign: 'center' }}>Hold a message in the chat and tap the bookmark to keep it here.</Muted>
      </View>
    );
  }
  return (
    <FlatList
      style={{ backgroundColor: colors.cream }}
      data={items}
      keyExtractor={(m) => m.id}
      contentContainerStyle={{ padding: space(5), paddingBottom: insets.bottom + space(6), gap: space(3) }}
      onEndReached={() => void loadMore()}
      onEndReachedThreshold={0.5}
      renderItem={({ item: m }) => {
        const k = m.photo ? Math.min(PHOTO_MAX.width / m.photo.width, PHOTO_MAX.height / m.photo.height) : 1;
        return (
          <Animated.View
            entering={FadeIn.duration(200)}
            exiting={FadeOut.duration(150)}
            layout={LinearTransition.duration(200)}
            style={s.card}
          >
            <View style={s.head}>
              <Text style={s.who} numberOfLines={1}>
                {m.fromMe ? 'You' : name}
              </Text>
              <Text style={s.when}>
                {formatDay(m.createdAt)}, {formatTime(m.createdAt)}
              </Text>
              <Pressable onPress={() => void remove(m)} hitSlop={12} accessibilityLabel="Take out of saved messages">
                <Icon name="bookmark" size={20} color={colors.rose} />
              </Pressable>
            </View>
            {m.photo ? (
              <Pressable
                onPress={() => router.push({ pathname: '/photo', params: { path: `/messages/${m.id}`, key: `message-${m.id}` } })}
                accessibilityLabel="Open photo"
              >
                <Image
                  source={{ uri: `${API_URL}/messages/${m.id}/thumb`, headers, cacheKey: `message-thumb-${m.id}` }}
                  style={[s.photo, { width: m.photo.width * k, height: m.photo.height * k }]}
                  contentFit="cover"
                  transition={150}
                />
              </Pressable>
            ) : null}
            {m.voice ? (
              <VoiceBubble id={m.id} voice={{ ...m.voice, played: true }} mine={m.fromMe} onListen={() => {}} />
            ) : null}
            {m.text ? (
              <LinkedText style={[s.text, tallText(m.text, 16)]} selectable>
                {m.text}
              </LinkedText>
            ) : null}
          </Animated.View>
        );
      }}
    />
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(8), backgroundColor: colors.cream },
  emptyTitle: { fontSize: 18, fontWeight: '800', color: colors.ink, marginTop: space(3), marginBottom: space(1) },
  card: { backgroundColor: colors.white, borderRadius: radius.lg, padding: space(4), gap: space(2), ...shadow.card },
  head: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  who: { fontSize: 13, fontWeight: '800', color: colors.roseDark, flexShrink: 1 },
  when: { flex: 1, fontSize: 12, color: colors.muted },
  text: { fontSize: 16, lineHeight: 22, color: colors.ink },
  photo: { borderRadius: radius.md, backgroundColor: colors.blush },
});
