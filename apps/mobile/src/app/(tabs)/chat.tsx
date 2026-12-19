import { MESSAGE_MAX } from '@lockheart/shared';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDialog } from '../../components/Dialog';
import { Icon } from '../../components/Icon';
import { Muted } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { API_URL } from '../../lib/config';
import { formatAgo, formatDay, formatTime } from '../../lib/format';
import { setChatOpen, useLive } from '../../lib/live';
import { pickPhoto } from '../../lib/photo';
import { STATUS_ICONS, statusLabel } from '../../lib/status';
import { colors, space, TAB_BAR_SPACE } from '../../lib/theme';
import { toast } from '../../lib/toast';
import { useAuthHeader } from '../../lib/use-auth-header';
import { useChat, type ChatMessage } from '../../lib/use-chat';
import { useCouple } from '../../lib/use-couple';
import { useKeyboardOpen } from '../../lib/use-keyboard-open';

/** Messages this close together form one group with one time under it. */
const GROUP_MS = 5 * 60_000;

export default function Chat() {
  const insets = useSafeAreaInsets();
  const headers = useAuthHeader();
  const dialog = useDialog();
  const { couple } = useCouple();
  const { partnerStatus } = useLive();
  const chat = useChat();
  const { messages, setVisible } = chat;
  const [text, setText] = useState('');
  const typing = useKeyboardOpen();
  const [openedAt] = useState(() => new Date().toISOString());
  const name = couple?.partner ? (couple.partner.displayName ?? couple.partner.username) : ' ';

  useFocusEffect(
    useCallback(() => {
      setVisible(true);
      setChatOpen(true);
      return () => {
        setVisible(false);
        setChatOpen(false);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  const send = () => {
    const body = text.trim();
    if (!body) return;
    setText('');
    chat.sendText(body);
  };

  const addPhoto = async () => {
    const source = await dialog.choose<'library' | 'camera'>('Send a photo', [
      { label: 'Choose a photo', value: 'library', icon: 'images' },
      { label: 'Take a photo', value: 'camera', icon: 'camera' },
    ]);
    if (!source) return;
    try {
      const uri = await pickPhoto(source);
      if (uri) await chat.sendPhoto(uri);
    } catch (err) {
      toast(errorMessage(err), true);
    }
  };

  const onHold = async (m: ChatMessage) => {
    if (!m.fromMe || m.state === 'sending') return;
    const choice = await dialog.choose<'retry' | 'delete'>(m.state === 'failed' ? 'This one wasn’t sent' : 'Your message', [
      ...(m.state === 'failed' ? [{ label: 'Try again', value: 'retry' as const, icon: 'refresh' as const }] : []),
      { label: m.state === 'failed' ? 'Delete' : 'Delete for both of you', value: 'delete', icon: 'trash-outline', destructive: true },
    ]);
    if (choice === 'retry') chat.retry(m);
    if (choice === 'delete') await chat.remove(m).catch((err) => toast(errorMessage(err), true));
  };

  const onPress = (m: ChatMessage) => {
    if (m.state === 'failed') chat.retry(m);
    else if (m.photo && !m.state) router.push({ pathname: '/photo', params: { path: `/messages/${m.id}`, key: `message-${m.id}` } });
  };

  const newestMine = messages?.find((m) => m.fromMe && !m.state)?.id;

  return (
    <KeyboardAvoidingView style={s.screen} behavior="padding">
      <View style={[s.header, { paddingTop: insets.top + space(3) }]}>
        <View style={{ flex: 1 }}>
          <Text style={s.title} numberOfLines={1}>
            {name}
          </Text>
        </View>
        {partnerStatus ? (
          <Animated.View key={partnerStatus.id} entering={FadeIn} style={s.status}>
            <Image source={STATUS_ICONS[partnerStatus.id]} style={{ width: 30, height: 30 }} />
            <View>
              <Text style={s.statusText}>{statusLabel(partnerStatus.id)}</Text>
              <Text style={s.statusAgo}>{formatAgo(partnerStatus.at)}</Text>
            </View>
          </Animated.View>
        ) : null}
      </View>

      {!messages || !headers ? (
        <View style={s.center}>{chat.error ? <Muted>{chat.error}</Muted> : <ActivityIndicator color={colors.rose} size="large" />}</View>
      ) : messages.length === 0 ? (
        <Animated.View entering={FadeIn.duration(300)} style={s.center}>
          <Image source={STATUS_ICONS.happy} style={{ width: 96, height: 96 }} />
          <Text style={s.emptyTitle}>Just the two of you</Text>
          <Muted style={{ textAlign: 'center' }}>Say something sweet.</Muted>
        </Animated.View>
      ) : (
        <FlatList
          inverted
          data={messages}
          keyExtractor={(m) => m.id}
          contentContainerStyle={s.list}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          onEndReached={() => void chat.loadMore()}
          onEndReachedThreshold={0.5}
          ListFooterComponent={chat.hasMore ? <ActivityIndicator color={colors.rose} style={{ margin: 16 }} /> : undefined}
          renderItem={({ item, index }) => {
            const older = messages[index + 1];
            const newer = messages[index - 1];
            const day = formatDay(item.createdAt);
            return (
              <Bubble
                message={item}
                headers={headers}
                day={!older || formatDay(older.createdAt) !== day ? day : null}
                first={!older || !sameGroup(older, item)}
                last={!newer || !sameGroup(item, newer)}
                note={
                  item.state === 'sending'
                    ? 'Sending…'
                    : item.state === 'failed'
                      ? 'Not sent. Tap to try again'
                      : item.id === newestMine && chat.partnerReadAt && chat.partnerReadAt >= item.createdAt
                        ? 'Seen'
                        : null
                }
                animate={item.createdAt > openedAt}
                onPress={onPress}
                onHold={onHold}
              />
            );
          }}
        />
      )}

      <View style={[s.composer, { paddingBottom: typing ? space(2) : insets.bottom + TAB_BAR_SPACE + space(2) }]}>
        <Pressable onPress={() => void addPhoto()} style={({ pressed }) => [s.photoButton, { opacity: pressed ? 0.6 : 1 }]} accessibilityLabel="Send a photo">
          <Icon name="image-outline" size={24} color={colors.rose} />
        </Pressable>
        <TextInput
          value={text}
          onChangeText={setText}
          multiline
          maxLength={MESSAGE_MAX}
          placeholder="Message"
          placeholderTextColor={colors.muted}
          style={s.input}
        />
        <SendButton ready={!!text.trim()} onPress={send} />
      </View>
    </KeyboardAvoidingView>
  );
}

const sameGroup = (a: ChatMessage, b: ChatMessage) =>
  a.fromMe === b.fromMe &&
  Date.parse(b.createdAt) - Date.parse(a.createdAt) < GROUP_MS &&
  formatDay(a.createdAt) === formatDay(b.createdAt);

function SendButton({ ready, onPress }: { ready: boolean; onPress: () => void }) {
  const on = useSharedValue(0);
  useEffect(() => {
    on.set(withTiming(ready ? 1 : 0, { duration: 160 }));
  }, [on, ready]);
  const style = useAnimatedStyle(() => ({ opacity: 0.35 + on.get() * 0.65, transform: [{ scale: 0.88 + on.get() * 0.12 }] }));
  return (
    <Pressable onPress={onPress} disabled={!ready} accessibilityLabel="Send">
      <Animated.View style={[s.send, style]}>
        <Icon name="arrow-up" size={24} color={colors.white} />
      </Animated.View>
    </Pressable>
  );
}

type BubbleProps = {
  message: ChatMessage;
  headers: Record<string, string>;
  day: string | null;
  first: boolean;
  last: boolean;
  note: string | null;
  animate: boolean;
  onPress: (m: ChatMessage) => void;
  onHold: (m: ChatMessage) => void;
};

const PHOTO_MAX = { width: 220, height: 280 };

const Bubble = memo(function Bubble({ message: m, headers, day, first, last, note, animate, onPress, onHold }: BubbleProps) {
  const mine = m.fromMe;
  const k = m.photo ? Math.min(PHOTO_MAX.width / m.photo.width, PHOTO_MAX.height / m.photo.height) : 1;
  return (
    <Animated.View entering={animate ? FadeInDown.duration(220) : undefined}>
      {day ? <Text style={s.day}>{day}</Text> : null}
      <View style={[s.line, { alignItems: mine ? 'flex-end' : 'flex-start', marginTop: first ? space(2.5) : 3 }]}>
        <Pressable
          onPress={() => onPress(m)}
          onLongPress={() => onHold(m)}
          delayLongPress={300}
          style={[
            s.bubble,
            mine ? s.mine : s.theirs,
            mine ? { borderTopRightRadius: first ? R : r, borderBottomRightRadius: last ? R : r } : { borderTopLeftRadius: first ? R : r, borderBottomLeftRadius: last ? R : r },
            m.photo && s.photoBubble,
            m.state === 'failed' && { opacity: 0.6 },
          ]}
        >
          {m.photo ? (
            <Image
              source={m.localUri ? { uri: m.localUri } : { uri: `${API_URL}/messages/${m.id}/thumb`, headers, cacheKey: `message-thumb-${m.id}` }}
              style={{ width: Math.max(90, m.photo.width * k), height: Math.max(90, m.photo.height * k), backgroundColor: colors.blush }}
              contentFit="cover"
              transition={m.localUri ? 0 : 150}
            />
          ) : (
            <Text style={[s.text, mine && { color: colors.white }]}>{m.text}</Text>
          )}
        </Pressable>
        {last || note ? (
          <Text style={[s.time, m.state === 'failed' && { color: colors.danger }]} onPress={m.state === 'failed' ? () => onPress(m) : undefined} suppressHighlighting>
            {m.state ? note : formatTime(m.createdAt) + (note ? ` · ${note}` : '')}
          </Text>
        ) : null}
      </View>
    </Animated.View>
  );
});

const R = 20;
const r = 7;

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(3),
    minHeight: 46,
    paddingHorizontal: space(6),
    paddingBottom: space(2.5),
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  title: { fontSize: 26, fontWeight: '800', color: colors.ink },
  status: { flexDirection: 'row', alignItems: 'center', gap: space(1.5) },
  statusText: { fontSize: 13, fontWeight: '700', color: colors.ink },
  statusAgo: { fontSize: 11, color: colors.muted },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(8) },
  emptyTitle: { fontSize: 18, fontWeight: '800', color: colors.ink, marginTop: space(3), marginBottom: space(1) },
  list: { paddingHorizontal: space(4), paddingVertical: space(3) },
  day: { alignSelf: 'center', fontSize: 12, fontWeight: '700', color: colors.muted, marginTop: space(5), marginBottom: space(1) },
  line: { maxWidth: '100%' },
  bubble: { maxWidth: '80%', borderRadius: R, paddingHorizontal: 15, paddingVertical: 9, overflow: 'hidden' },
  mine: { backgroundColor: colors.rose },
  theirs: { backgroundColor: colors.white },
  photoBubble: { paddingHorizontal: 0, paddingVertical: 0 },
  text: { fontSize: 16, lineHeight: 22, color: colors.ink },
  time: { fontSize: 11, color: colors.muted, marginTop: 3, marginHorizontal: space(2) },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: space(2), paddingHorizontal: space(4), paddingTop: space(2) },
  photoButton: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' },
  input: {
    flex: 1,
    minHeight: 46,
    maxHeight: 130,
    borderRadius: 23,
    paddingHorizontal: space(4.5),
    paddingTop: 11,
    paddingBottom: 11,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  send: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.rose, alignItems: 'center', justifyContent: 'center' },
});
