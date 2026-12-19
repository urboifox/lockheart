import { MESSAGE_MAX, type Reaction } from '@lockheart/shared';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  Vibration,
  View,
} from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  ZoomIn,
  ZoomOut,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { toIsoDate } from '../../components/CalendarSheet';
import { useDialog } from '../../components/Dialog';
import { Icon } from '../../components/Icon';
import { ChatLiquid } from '../../components/ChatLiquid';
import { ChatMagic } from '../../components/ChatMagic';
import { REACTION_BAR, ReactionBar, ReactionPill } from '../../components/Reactions';
import { SwipeToReply } from '../../components/SwipeToReply';
import { IconButton, Muted } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { API_URL } from '../../lib/config';
import { formatAgo, formatDay, formatTime } from '../../lib/format';
import { setChatOpen, useLive } from '../../lib/live';
import { pickPhoto } from '../../lib/photo';
import { STATUS_ICONS, statusLabel } from '../../lib/status';
import { tallText } from '../../lib/tall-text';
import { colors, pinkCaret, shadow, space, TAB_BAR_SPACE } from '../../lib/theme';
import { findMagic } from '../../lib/magic';
import { toast } from '../../lib/toast';
import { useAuthHeader } from '../../lib/use-auth-header';
import { useChat, type ChatMessage, type Mark } from '../../lib/use-chat';
import { useCouple } from '../../lib/use-couple';
import { clearChatNotifications } from '../../lib/clear-notifications';
import { useMagic } from '../../lib/use-magic';
import { useKeyboardOpen } from '../../lib/use-keyboard-open';

/** Messages this close together sit tighter, as one group. */
const GROUP_MS = 5 * 60_000;
const DOUBLE_TAP_MS = 300;
type ViewRef = ComponentRef<typeof View>;

/** The message you're holding, and where it is in the list's area. `newest`: if that changes, the list has moved. */
type Selection = { id: string; top: number; height: number; newest?: string };

export default function Chat() {
  const insets = useSafeAreaInsets();
  const headers = useAuthHeader();
  const dialog = useDialog();
  const { couple } = useCouple();
  const { partnerStatus } = useLive();
  const chat = useChat();
  const { messages } = chat;
  const [focused, setFocused] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const area = useRef<ViewRef>(null);
  const [areaHeight, setAreaHeight] = useState(0);
  const lastTap = useRef<{ id: string; at: number; open?: ReturnType<typeof setTimeout> } | null>(null);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  /** The message being changed, and what was in the box before. */
  const [editing, setEditing] = useState<{ message: ChatMessage; draft: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const magic = useMagic(messages, focused);
  const list = useRef<FlatList<ChatMessage>>(null);
  const [scrolledUp, setScrolledUp] = useState(false);
  const typing = useKeyboardOpen();
  const [openedAt] = useState(() => new Date().toISOString());
  const name = couple?.partner ? (couple.partner.displayName ?? couple.partner.username) : ' ';

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      setChatOpen(true);
      return () => {
        setFocused(false);
        setSelection(null);
        setChatOpen(false);
      };
    }, []),
  );

  // What's in the chat doesn't need a notification anymore: when you open it, come back to the app with it
  // open, or a new message shows up. The notification can land a little after the message, so once more then.
  const newestId = messages?.find((m) => !m.fromMe)?.id;
  useEffect(() => {
    if (!focused) return;
    const clear = () => {
      if (AppState.currentState === 'active') void clearChatNotifications(name);
    };
    clear();
    const again = setTimeout(clear, 2500);
    const sub = AppState.addEventListener('change', clear);
    return () => {
      clearTimeout(again);
      sub.remove();
    };
  }, [focused, name, newestId]);

  const quote = replyTo && { id: replyTo.id, fromMe: replyTo.fromMe, text: replyTo.text };
  const toNewest = () => list.current?.scrollToOffset({ offset: 0, animated: true });

  const stopEditing = () => {
    if (!editing) return;
    setText(editing.draft);
    setEditing(null);
  };

  const saveEdit = async (message: ChatMessage, body: string) => {
    setSaving(true);
    try {
      if (body !== message.text) await chat.edit(message, body);
      stopEditing();
    } catch (err) {
      toast(errorMessage(err), true);
    } finally {
      setSaving(false);
    }
  };

  const send = () => {
    const body = text.trim();
    if (!body || saving) return;
    if (editing) return void saveEdit(editing.message, body);
    setText('');
    setReplyTo(null);
    chat.sendText(body, quote);
    magic.play(findMagic(body));
    toNewest();
  };

  const startReply = useCallback((m: ChatMessage) => {
    setReplyTo(m);
    input.current?.focus();
  }, []);

  const jumpTo = (id: string) => {
    const index = messages?.findIndex((m) => m.id === id) ?? -1;
    if (index < 0) return toast('That one is further up');
    list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true });
  };

  const addPhoto = async () => {
    const source = await dialog.choose<'library' | 'camera'>('Send a photo', [
      { label: 'Choose a photo', value: 'library', icon: 'images' },
      { label: 'Take a photo', value: 'camera', icon: 'camera' },
    ]);
    if (!source) return;
    try {
      const uri = await pickPhoto(source);
      if (!uri) return;
      setReplyTo(null);
      await chat.sendPhoto(uri, quote);
      toNewest();
    } catch (err) {
      toast(errorMessage(err), true);
    }
  };

  const selected = selection && selection.newest === messages?.[0]?.id ? (messages?.find((m) => m.id === selection.id) ?? null) : null;
  const isSelecting = !!selected;
  useEffect(() => {
    if (!isSelecting) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSelection(null);
      return true;
    });
    return () => sub.remove();
  }, [isSelecting]);

  const onHold = async (m: ChatMessage, bubble: ViewRef | null) => {
    if (m.state === 'sending') return;
    if (m.state === 'failed') {
      const choice = await dialog.choose<'retry' | 'delete'>('This one wasn’t sent', [
        { label: 'Try again', value: 'retry', icon: 'refresh' },
        { label: 'Delete', value: 'delete', icon: 'trash-outline', destructive: true },
      ]);
      if (choice === 'retry') chat.retry(m);
      if (choice === 'delete') void chat.remove(m);
      return;
    }
    Vibration.vibrate(12);
    area.current?.measureInWindow((_x, areaTop) => {
      bubble?.measureInWindow((_bx, top, _w, height) => setSelection({ id: m.id, top: top - areaTop, height, newest: messages?.[0]?.id }));
    });
  };

  const react = (m: ChatMessage, reaction: Reaction | null) => {
    setSelection(null);
    chat.react(m, reaction).catch((err) => toast(errorMessage(err), true));
  };

  const save = async (m: ChatMessage) => {
    setSelection(null);
    try {
      await chat.save(m, !m.saved);
      toast(m.saved ? 'Not saved anymore' : 'Saved');
    } catch (err) {
      toast(errorMessage(err), true);
    }
  };

  const startEditing = (m: ChatMessage) => {
    setSelection(null);
    setReplyTo(null);
    setEditing({ message: m, draft: editing?.draft ?? text });
    setText(m.text ?? '');
    input.current?.focus();
  };

  const pin = (m: ChatMessage) => {
    setSelection(null);
    router.push({ pathname: '/moment/edit', params: { messageId: m.id, date: toIsoDate(new Date(m.createdAt)) } });
  };

  const remove = async (m: ChatMessage) => {
    setSelection(null);
    const sure = await dialog.confirm({
      title: 'Delete this message?',
      message: 'It disappears for both of you.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!sure) return;
    try {
      await chat.remove(m);
      if (replyTo?.id === m.id) setReplyTo(null);
      if (editing?.message.id === m.id) stopEditing();
    } catch (err) {
      toast(errorMessage(err), true);
    }
  };

  /** Twice: a heart. Once, after waiting a moment for a second tap: opens a photo, or plays the message's effect again. */
  const onPress = (m: ChatMessage) => {
    if (m.state === 'failed') return chat.retry(m);
    if (m.state) return;
    const before = lastTap.current;
    lastTap.current = null;
    if (before?.id === m.id && Date.now() - before.at < DOUBLE_TAP_MS) {
      clearTimeout(before.open);
      return react(m, m.reactions.mine === 'heart' ? null : 'heart');
    }
    const effect = findMagic(m.text);
    const open = m.photo
      ? setTimeout(() => router.push({ pathname: '/photo', params: { path: `/messages/${m.id}`, key: `message-${m.id}` } }), DOUBLE_TAP_MS)
      : effect
        ? setTimeout(() => magic.play(effect), DOUBLE_TAP_MS)
        : undefined;
    lastTap.current = { id: m.id, at: Date.now(), open };
  };

  const night = magic.dark;

  // Above the message; under it if there's no room, and always inside the list's area.
  const barTop = selection
    ? Math.max(
        8,
        Math.min(
          selection.top >= REACTION_BAR.height + 16 ? selection.top - REACTION_BAR.height - 8 : selection.top + selection.height + 8,
          areaHeight - REACTION_BAR.height - 8,
        ),
      )
    : 0;

  return (
    <View style={s.screen}>
      <ChatLiquid here={focused} both={chat.partnerHere} splash={magic.splash} show={magic.show} />
      <ChatMagic show={magic.show} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        {/* The line would show through the liquid's colors, so it's gone during an effect. */}
        <Animated.View style={[s.header, { paddingTop: insets.top + space(3) }, !!magic.show && { borderBottomColor: CLEAR }]}>
          {selected ? (
            <Animated.View key="actions" entering={FadeIn.duration(140)} style={s.headerRow}>
              <IconButton icon="close" label="Cancel" size={40} onPress={() => setSelection(null)} />
              <View style={{ flex: 1 }} />
              <IconButton
                icon="arrow-undo-outline"
                label="Reply"
                size={40}
                onPress={() => {
                  setSelection(null);
                  stopEditing();
                  startReply(selected);
                }}
              />
              <IconButton
                icon={selected.saved ? 'bookmark' : 'bookmark-outline'}
                label={selected.saved ? 'Take out of saved messages' : 'Save message'}
                size={40}
                onPress={() => void save(selected)}
              />
              {selected.photo ? (
                <IconButton icon="images-outline" label="Pin to our board" size={40} onPress={() => pin(selected)} />
              ) : null}
              {selected.fromMe && selected.text != null ? (
                <IconButton icon="pencil" label="Edit" size={40} onPress={() => startEditing(selected)} />
              ) : null}
              {selected.fromMe ? (
                <IconButton icon="trash-outline" label="Delete for both of you" size={40} onPress={() => void remove(selected)} />
              ) : null}
            </Animated.View>
          ) : (
            <View style={s.headerRow}>
              <View style={{ flex: 1 }}>
                <Animated.Text style={[s.title, s.fading, night && { color: colors.white }]} numberOfLines={1}>
                  {name}
                </Animated.Text>
              </View>
              {partnerStatus ? (
                <Animated.View key={partnerStatus.id} entering={FadeIn} style={s.status}>
                  <Image source={STATUS_ICONS[partnerStatus.id]} style={{ width: 30, height: 30 }} />
                  <View>
                    <Animated.Text style={[s.statusText, s.fading, night && { color: colors.white }]}>
                      {statusLabel(partnerStatus.id)}
                    </Animated.Text>
                    <Animated.Text style={[s.statusAgo, s.fading, night && { color: colors.blush }]}>
                      {formatAgo(partnerStatus.at)}
                    </Animated.Text>
                  </View>
                </Animated.View>
              ) : null}
              <IconButton icon="bookmarks-outline" label="Saved messages" size={40} onPress={() => router.push('/saved')} />
            </View>
          )}
        </Animated.View>

        <View
          ref={area}
          collapsable={false}
          style={{ flex: 1 }}
          onLayout={(e) => {
            setAreaHeight(e.nativeEvent.layout.height);
            setSelection(null);
          }}
        >
          {!messages || !headers ? (
            <View style={s.center}>
              {chat.error ? <Muted>{chat.error}</Muted> : <ActivityIndicator color={colors.rose} size="large" />}
            </View>
          ) : messages.length === 0 ? (
            <Animated.View entering={FadeIn.duration(300)} style={s.center}>
              <Image source={STATUS_ICONS.happy} style={{ width: 96, height: 96 }} />
              <Text style={s.emptyTitle}>Just the two of you</Text>
              <Muted style={{ textAlign: 'center' }}>Say something sweet.</Muted>
            </Animated.View>
          ) : (
            <FlatList
              ref={list}
              inverted
              // Not measured yet: go near it first, then exactly there.
              onScrollToIndexFailed={({ index, averageItemLength }) => {
                list.current?.scrollToOffset({ offset: index * averageItemLength, animated: true });
                setTimeout(() => list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true }), 350);
              }}
              data={messages}
              keyExtractor={(m) => m.id}
              contentContainerStyle={s.list}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              onScroll={(e) => setScrolledUp(e.nativeEvent.contentOffset.y > 300)}
              scrollEventThrottle={100}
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
                    mark={chat.marks(item)}
                    selected={selected?.id === item.id}
                    animate={item.createdAt > openedAt}
                    onPress={onPress}
                    onHold={onHold}
                    onReply={(msg) => {
                      stopEditing();
                      startReply(msg);
                    }}
                    onQuote={jumpTo}
                  />
                );
              }}
            />
          )}

          {scrolledUp && !selected ? (
            <Animated.View entering={ZoomIn.duration(160)} exiting={ZoomOut.duration(140)} style={s.down}>
              <Pressable
                onPress={toNewest}
                accessibilityRole="button"
                accessibilityLabel="Newest messages"
                hitSlop={8}
                style={({ pressed }) => [s.downButton, { opacity: pressed ? 0.6 : 1 }]}
              >
                <Icon name="chevron-down" size={22} color={colors.rose} />
              </Pressable>
            </Animated.View>
          ) : null}

          {selected ? (
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setSelection(null)} accessibilityLabel="Cancel">
              <View style={[s.barSpot, { top: barTop }, selected.fromMe ? { right: space(4) } : { left: space(4) }]}>
                <ReactionBar mine={selected.reactions.mine} fromRight={selected.fromMe} onPick={(reaction) => react(selected, reaction)} />
              </View>
            </Pressable>
          ) : null}
        </View>

        {editing ? (
          <Animated.View key="edit" entering={FadeInDown.duration(180)} style={s.replyBar}>
            <Icon name="pencil" size={18} color={colors.rose} />
            <View style={{ flex: 1 }}>
              <Text style={s.replyName}>Edit message</Text>
              <Text style={s.replyText} numberOfLines={1}>
                {editing.message.text}
              </Text>
            </View>
            <Pressable onPress={stopEditing} disabled={saving} hitSlop={12} accessibilityLabel="Stop editing">
              <Icon name="close-circle" size={24} color={colors.roseSoft} />
            </Pressable>
          </Animated.View>
        ) : replyTo ? (
          <Animated.View entering={FadeInDown.duration(180)} style={s.replyBar}>
            <View style={s.replyLine} />
            <View style={{ flex: 1 }}>
              <Text style={s.replyName}>Reply</Text>
              <Text style={s.replyText} numberOfLines={1}>
                {replyTo.text ?? 'Photo'}
              </Text>
            </View>
            <Pressable onPress={() => setReplyTo(null)} hitSlop={12} accessibilityLabel="Don’t reply">
              <Icon name="close-circle" size={24} color={colors.roseSoft} />
            </Pressable>
          </Animated.View>
        ) : null}

        <View style={[s.composer, { paddingBottom: typing ? space(2) : insets.bottom + TAB_BAR_SPACE + space(2) }]}>
          <Pressable
            onPress={() => void addPhoto()}
            style={({ pressed }) => [s.photoButton, { opacity: pressed ? 0.6 : 1 }]}
            accessibilityLabel="Send a photo"
          >
            <Icon name="image-outline" size={24} color={colors.rose} />
          </Pressable>
          <TextInput
            {...pinkCaret}
            ref={input}
            value={text}
            onChangeText={setText}
            multiline
            maxLength={MESSAGE_MAX}
            placeholder="Message"
            placeholderTextColor={colors.muted}
            style={s.input}
          />
          <SendButton ready={!!text.trim() && !saving} onPress={send} />
        </View>
      </KeyboardAvoidingView>
    </View>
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
  const style = useAnimatedStyle(() => ({ opacity: 0.35 + on.get() * 0.65 }));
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
  mark: Mark;
  selected: boolean;
  animate: boolean;
  onPress: (m: ChatMessage) => void;
  onHold: (m: ChatMessage, bubble: ViewRef | null) => void;
  onReply: (m: ChatMessage) => void;
  onQuote: (id: string) => void;
};

const PHOTO_MAX = { width: 220, height: 280 };

const Bubble = memo(function Bubble({
  message: m,
  headers,
  day,
  first,
  last,
  mark,
  selected,
  animate,
  onPress,
  onHold,
  onReply,
  onQuote,
}: BubbleProps) {
  const mine = m.fromMe;
  const k = m.photo ? Math.min(PHOTO_MAX.width / m.photo.width, PHOTO_MAX.height / m.photo.height) : 1;
  const quote = m.replyTo;
  const box = useRef<ViewRef>(null);
  const hold = () => onHold(m, box.current);
  return (
    <Animated.View entering={animate ? FadeInDown.duration(220) : undefined}>
      {day ? <Text style={s.day}>{day}</Text> : null}
      <SwipeToReply enabled={!m.state} onReply={() => onReply(m)}>
        <View style={[s.line, { alignItems: mine ? 'flex-end' : 'flex-start', marginTop: first ? space(2.5) : 3 }]}>
          {selected ? <Animated.View entering={FadeIn.duration(120)} exiting={FadeOut.duration(120)} style={s.highlight} /> : null}
          <View ref={box} collapsable={false} style={s.box}>
            <Pressable
              onPress={() => onPress(m)}
              onLongPress={hold}
              delayLongPress={300}
              style={[
                s.bubble,
                mine ? s.mine : s.theirs,
                mine
                  ? { borderTopRightRadius: first ? R : r, borderBottomRightRadius: last ? R : r }
                  : { borderTopLeftRadius: first ? R : r, borderBottomLeftRadius: last ? R : r },
                m.photo && s.photoBubble,
                m.state === 'failed' && { opacity: 0.6 },
              ]}
            >
              {quote ? (
                <Pressable
                  onPress={() => onQuote(quote.id)}
                  onLongPress={hold}
                  delayLongPress={300}
                  style={[s.quote, mine ? s.quoteMine : s.quoteTheirs, m.photo && s.quotePhoto]}
                  accessibilityLabel="Go to the message this answers"
                >
                  <Text style={[s.quoteText, tallText(quote.text ?? '', 14)]} numberOfLines={2}>
                    {quote.text ?? 'Photo'}
                  </Text>
                </Pressable>
              ) : null}
              {m.photo ? (
                <Image
                  source={
                    m.localUri
                      ? { uri: m.localUri }
                      : { uri: `${API_URL}/messages/${m.id}/thumb`, headers, cacheKey: `message-thumb-${m.id}` }
                  }
                  style={{
                    width: Math.max(90, m.photo.width * k),
                    height: Math.max(90, m.photo.height * k),
                    backgroundColor: colors.blush,
                  }}
                  contentFit="cover"
                  transition={m.localUri ? 0 : 150}
                />
              ) : null}
              {/* The time sits next to a short text, and on its own line when there's no room. */}
              <View style={m.photo ? s.photoMeta : s.textRow}>
                {m.photo ? null : <Text style={[s.text, tallText(m.text ?? '', 16)]}>{m.text}</Text>}
                <View style={m.photo ? null : s.beside}>
                  <Meta message={m} mark={mark} />
                </View>
              </View>
            </Pressable>
            <ReactionPill theirs={m.reactions.theirs} mine={m.reactions.mine} />
          </View>
          {m.state === 'failed' ? (
            <Text style={s.failed} onPress={() => onPress(m)} suppressHighlighting>
              Not sent. Tap to try again
            </Text>
          ) : null}
        </View>
      </SwipeToReply>
    </Animated.View>
  );
});

const MARKS = { sent: 'Sent', arrived: 'Arrived', seen: 'Seen' };

/** The time, and on your own messages the checks: one is sent, two arrived, two pink ones seen. */
function Meta({ message: m, mark }: { message: ChatMessage; mark: Mark }) {
  const color = m.photo ? colors.white : m.fromMe ? 'rgba(58,31,42,0.62)' : colors.muted;
  const seen = m.photo ? colors.roseSoft : colors.roseDark;
  return (
    <View style={s.meta}>
      {m.saved ? <Icon name="bookmark" size={11} color={color} /> : null}
      <Text style={[s.time, { color }]}>{(m.edited ? 'Edited ' : '') + formatTime(m.createdAt)}</Text>
      {!m.fromMe ? null : m.state ? (
        <Icon name={m.state === 'failed' ? 'alert-circle-outline' : 'time-outline'} size={14} color={color} />
      ) : (
        <View accessible accessibilityLabel={MARKS[mark]}>
          <Icon name={mark === 'sent' ? 'checkmark' : 'checkmark-done'} size={16} color={mark === 'seen' ? seen : color} />
        </View>
      )}
    </View>
  );
}

const R = 20;
const r = 7;

/** The header line's own color, see-through: fading from plain `transparent` passes through gray. */
const CLEAR = `${colors.line}00`;

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  header: {
    paddingHorizontal: space(6),
    paddingBottom: space(2.5),
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
    transitionProperty: 'borderBottomColor',
    transitionDuration: 350,
  },
  // The same height with the name and with the buttons, so nothing jumps.
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: space(2.5), height: 42 },
  down: { position: 'absolute', right: space(4), bottom: space(3) },
  downButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
    ...shadow.card,
  },
  barSpot: { position: 'absolute' },
  title: { fontSize: 26, fontWeight: '800', color: colors.ink },
  fading: { transitionProperty: 'color', transitionDuration: 350 },
  status: { flexDirection: 'row', alignItems: 'center', gap: space(1.5) },
  statusText: { fontSize: 13, fontWeight: '700', color: colors.ink },
  statusAgo: { fontSize: 11, color: colors.muted },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(8) },
  emptyTitle: { fontSize: 18, fontWeight: '800', color: colors.ink, marginTop: space(3), marginBottom: space(1) },
  list: { paddingHorizontal: space(4), paddingVertical: space(3) },
  day: { alignSelf: 'center', fontSize: 12, fontWeight: '700', color: colors.muted, marginTop: space(5), marginBottom: space(1) },
  line: { maxWidth: '100%' },
  highlight: {
    position: 'absolute',
    top: -3,
    bottom: -3,
    left: -space(4),
    right: -space(4),
    backgroundColor: 'rgba(232,69,107,0.16)',
  },
  box: { maxWidth: '80%' },
  bubble: { borderRadius: R, paddingHorizontal: 15, paddingVertical: 9, overflow: 'hidden' },
  mine: { backgroundColor: colors.mine },
  theirs: { backgroundColor: colors.white },
  photoBubble: { paddingHorizontal: 0, paddingVertical: 0 },
  textRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'flex-end', columnGap: 7 },
  // A percentage is a bit more while the bubble is being measured than in the finished one. Without that
  // room a rounding error could push the time to a second line the bubble has no height for.
  beside: { marginLeft: '2%' },
  // Never squeezed to fit the time beside it: the height was measured for this width.
  text: { flexGrow: 1, flexShrink: 0, maxWidth: '100%', fontSize: 16, lineHeight: 22, color: colors.ink },
  photoMeta: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    backgroundColor: 'rgba(58,31,42,0.5)',
  },
  quote: {
    borderRadius: 10,
    borderLeftWidth: 3,
    paddingHorizontal: 9,
    paddingVertical: 6,
    marginTop: 1,
    marginBottom: 6,
    marginHorizontal: -5,
  },
  quoteMine: { backgroundColor: 'rgba(255,255,255,0.38)', borderLeftColor: colors.roseDark },
  quoteTheirs: { backgroundColor: colors.cream, borderLeftColor: colors.rose },
  quotePhoto: { margin: 6, marginHorizontal: 6, maxWidth: 208 },
  quoteText: { fontSize: 14, lineHeight: 19, color: colors.ink, opacity: 0.9 },
  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(3),
    marginHorizontal: space(4),
    marginTop: space(2),
    paddingHorizontal: space(3.5),
    paddingVertical: space(2),
    borderRadius: 16,
    backgroundColor: colors.white,
  },
  replyLine: { width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: colors.rose },
  replyName: { fontSize: 12, fontWeight: '800', color: colors.roseDark },
  replyText: { fontSize: 14, color: colors.ink, marginTop: 1 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  time: { fontSize: 11 },
  failed: { fontSize: 12, fontWeight: '600', color: colors.danger, marginTop: 3, marginHorizontal: space(2) },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: space(2), paddingHorizontal: space(4), paddingTop: space(2) },
  photoButton: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' },
  input: {
    flex: 1,
    minHeight: 46,
    maxHeight: 130,
    borderRadius: 23,
    paddingHorizontal: space(4.5),
    // Room for one line of Arabic too, so the first letter never changes the height.
    paddingVertical: 6,
    textAlignVertical: 'center',
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  send: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.rose, alignItems: 'center', justifyContent: 'center' },
});
