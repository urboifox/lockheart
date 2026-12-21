import type { Reaction } from '@lockheart/shared';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useEffectEvent, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  Vibration,
  View,
} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  LinearTransition,
  withTiming,
  ZoomIn,
  ZoomOut,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Picture } from '../../components/Picture';
import { toIsoDate } from '../../components/CalendarSheet';
import { useDialog } from '../../components/Dialog';
import { Icon } from '../../components/Icon';
import { ChatLiquid } from '../../components/ChatLiquid';
import { ChatMagic } from '../../components/ChatMagic';
import { AnswerBar } from '../../components/AnswerBar';
import { Composer, type ComposerHandle } from '../../components/Composer';
import { LinkedText } from '../../components/LinkedText';
import { Press } from '../../components/Press';
import { usePauseOnLeave, usePlayAfter, useVoiceHeight, VoiceBubble } from '../../components/VoiceBubble';
import type { Recording } from '../../components/VoiceRecorder';
import { REACTION_BAR, ReactionBar, ReactionPill } from '../../components/Reactions';
import { SwipeToReply } from '../../components/SwipeToReply';
import { TypingHearts } from '../../components/TypingHearts';
import { IconButton, Muted } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { formatAgo, formatDay, formatTime } from '../../lib/format';
import { setChatOpen, useLive } from '../../lib/live';
import { pickPhoto, pickPhotos } from '../../lib/photo';
import { MAX_PICKS, setPicks } from '../../lib/photo-picks';
import { STATUS_ICONS, statusLabel } from '../../lib/status';
import { tallText } from '../../lib/tall-text';
import { colors, shadow, space } from '../../lib/theme';
import { findMagic } from '../../lib/magic';
import { toast } from '../../lib/toast';
import { useChat, type ChatMessage, type Mark } from '../../lib/use-chat';
import { useCouple } from '../../lib/use-couple';
import { clearChatNotifications } from '../../lib/clear-notifications';
import { useStable } from '../../lib/use-stable';
import { useNow } from '../../lib/use-now';
import { useMagic } from '../../lib/use-magic';

/** Messages this close together sit tighter, as one group. */
const GROUP_MS = 5 * 60_000;
const DOUBLE_TAP_MS = 300;
/** Scrolled this far from the newest message, you're reading something else. */
const AWAY = 60;
/** The button that brings you down starts to show here. */
const DOWN_FROM = 220;
type ViewRef = ComponentRef<typeof View>;

/** The message you're holding, and where it is in the list's area. `newest`: if that changes, the list has moved. */
type Selection = { id: string; top: number; height: number; area: number; newest?: string };

export default function Chat() {
  usePauseOnLeave();
  const insets = useSafeAreaInsets();
  const dialog = useDialog();
  const { couple } = useCouple();
  const { partnerStatus } = useLive();
  const now = useNow();
  // Changes once a day, so "Today" does too.
  const today = new Date(now).setHours(0, 0, 0, 0);
  const chat = useChat();
  const { messages } = chat;
  const [focused, setFocused] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const area = useRef<ViewRef>(null);
  const areaHeight = useRef(0);
  const lastTap = useRef<{ id: string; at: number; open?: ReturnType<typeof setTimeout> } | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  /** The message being changed, and what was in the box before. */
  const [editing, setEditing] = useState<{ message: ChatMessage; draft: string } | null>(null);
  const composer = useRef<ComposerHandle>(null);
  const magic = useMagic(messages, focused);
  const list = useRef<FlatList<ChatMessage>>(null);
  /** Off the newest message, and which one that was: nothing moves by itself now, and what comes in is counted. */
  const [away, setAway] = useState<{ newest?: string } | null>(null);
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

  const quote = replyTo && { id: replyTo.id, fromMe: replyTo.fromMe, text: replyTo.text, voice: !!replyTo.voice };
  const toNewest = () => {
    setSeeking(null);
    list.current?.scrollToOffset({ offset: 0, animated: true });
  };

  const stopEditing = () => {
    if (!editing) return;
    composer.current?.setText(editing.draft);
    setEditing(null);
  };

  const saveEdit = (message: ChatMessage, body: string) => {
    stopEditing();
    if (body !== message.text) chat.edit(message, body).catch((err) => toast(errorMessage(err), true));
  };

  const onType = (typing: boolean) => {
    if (!editing) chat.tellTyping(typing);
  };

  const send = (body: string) => {
    if (!body) return;
    if (editing) return saveEdit(editing.message, body);
    composer.current?.setText('');
    setReplyTo(null);
    chat.tellTyping(false, true);
    chat.sendText(body, quote);
    magic.play(findMagic(body));
    toNewest();
  };

  const setUp = (up: boolean) => {
    setAway(up ? { newest: messages?.[0]?.id } : null);
    chat.setAway(up);
  };
  /** How far up you are, and whether that counts as away. On the UI thread, so nothing here waits for the app. */
  const offset = useSharedValue(0);
  const isUp = useSharedValue(false);
  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      'worklet';
      offset.set(e.contentOffset.y);
      const up = e.contentOffset.y > AWAY;
      if (up === isUp.get()) return;
      isUp.set(up);
      scheduleOnRN(setUp, up);
    },
  });
  // Goes with your scrolling: fading while you're still on your way down, gone before you're there.
  const downStyle = useAnimatedStyle(() => {
    const k = Math.max(0, Math.min(1, (offset.get() - DOWN_FROM) / 140));
    return { opacity: k, transform: [{ scale: 0.7 + 0.3 * k }] };
  });
  const missed = away ? (messages ?? []).slice(0, Math.max(0, messages?.findIndex((m) => m.id === away.newest) ?? 0)) : [];
  const fresh = missed.filter((m) => !m.fromMe).length;

  const startReply = useCallback((m: ChatMessage) => {
    setReplyTo(m);
    composer.current?.openKeyboard();
  }, []);

  /** The message you just jumped to from an answer: its row lights up for a moment, so you see which one it is. */
  const [found, setFound] = useState<string | null>(null);
  const foundTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(foundTimer.current), []);
  /** On the way to a message further up: it's being loaded, or the list isn't there yet. */
  const [seeking, setSeeking] = useState<string | null>(null);
  const goTo = useEffectEvent((id: string) => {
    const index = messages?.findIndex((m) => m.id === id) ?? -1;
    if (index < 0) return;
    // From far away it would only be a blur. Not measured yet: see onScrollToIndexFailed.
    list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: !seeking });
  });
  const there = !!seeking && !!messages?.some((m) => m.id === seeking);
  // Again and again until the list has built its way up to it.
  useEffect(() => {
    if (!seeking || !there) return;
    goTo(seeking);
    const timer = setInterval(() => goTo(seeking), 120);
    return () => clearInterval(timer);
  }, [seeking, there]);
  const lightUp = (id: string) => {
    clearTimeout(foundTimer.current);
    setFound(id);
    foundTimer.current = setTimeout(() => setFound(null), FOUND_MS);
  };
  const onVisible = useStable({
    onVisible: ({ viewableItems }: { viewableItems: { key: string }[] }) => {
      if (!seeking || !viewableItems.some((v) => v.key === seeking)) return;
      lightUp(seeking);
      setSeeking(null);
    },
  }).onVisible;
  const jumpTo = async (id: string) => {
    const index = messages?.findIndex((m) => m.id === id) ?? -1;
    if (index >= 0 && index < NEAR) {
      list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true });
      return lightUp(id);
    }
    setSeeking(id);
    if (index >= 0) return;
    try {
      if (await chat.loadUntil(id)) return;
      toast('Couldn’t find that message');
    } catch (err) {
      toast(errorMessage(err), true);
    }
    setSeeking(null);
  };

  const sendVoice = (recording: Recording) => {
    setReplyTo(null);
    chat.sendVoice(recording, quote);
    toNewest();
  };

  /** Photos from your gallery or the camera go to a screen of their own first, to draw on them or add a caption. */
  const addPhotos = async (source: 'library' | 'camera') => {
    const shot = source === 'camera' ? await pickPhoto('camera') : null;
    const uris = source === 'camera' ? (shot ? [shot] : []) : await pickPhotos(MAX_PICKS);
    if (!uris.length) return;
    setPicks({
      uris,
      onSend: (photos) => {
        setReplyTo(null);
        toNewest();
        chat.sendPhotos(photos, quote).catch((err) => toast(errorMessage(err), true));
      },
    });
    router.push('/send-photos');
  };

  const selected =
    selection && (away || selection.newest === messages?.[0]?.id) ? (messages?.find((m) => m.id === selection.id) ?? null) : null;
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
      const choice = await dialog.choose<'retry' | 'delete'>(
        'This one wasn’t sent',
        [
          { label: 'Try again', value: 'retry', icon: 'refresh' },
          { label: 'Delete', value: 'delete', icon: 'trash-outline', destructive: true },
        ],
        undefined,
        true,
      );
      if (choice === 'retry') chat.retry(m);
      if (choice === 'delete') void chat.remove(m);
      return;
    }
    Vibration.vibrate(12);
    area.current?.measureInWindow((_x, areaTop) => {
      bubble?.measureInWindow((_bx, top, _w, height) =>
        setSelection({ id: m.id, top: top - areaTop, height, area: areaHeight.current, newest: messages?.[0]?.id }),
      );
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
    setEditing({ message: m, draft: editing?.draft ?? composer.current?.text() ?? '' });
    composer.current?.setText(m.text ?? '');
    composer.current?.openKeyboard();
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
      popup: true,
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
      ? setTimeout(() => router.push({ pathname: '/photo', params: { of: 'messages', id: m.id } }), DOUBLE_TAP_MS)
      : effect
        ? setTimeout(() => magic.play(effect), DOUBLE_TAP_MS)
        : undefined;
    lastTap.current = { id: m.id, at: Date.now(), open };
  };

  // As far from the last bubble as the message they're writing will be.
  const typingGap = messages?.[0]?.fromMe ? space(2.5) : 3;
  // Opening the chat, your partner typing or coming in: none of it should build every message again.
  const row = useStable({
    onPress,
    onHold,
    onReply: (m: ChatMessage) => {
      stopEditing();
      startReply(m);
    },
    onQuote: (id: string) => void jumpTo(id),
    onListen: chat.played,
  });

  const { voiceAfter } = useStable({
    /** Only if it's the very next message, whoever sent it. */
    voiceAfter: (id: string) => {
      const next = messages?.[messages.findIndex((m) => m.id === id) - 1];
      if (!next?.voice || next.state === 'failed') return null;
      if (!next.fromMe && !next.voice.played) chat.played(next);
      return { id: next.id, ms: next.voice.ms, localUri: next.localUri };
    },
  });
  usePlayAfter(voiceAfter);
  const heightOf = useVoiceHeight();

  const night = magic.dark;

  // Above the message; under it if there's no room, and always inside the list's area.
  const barTop = selection
    ? Math.max(
        8,
        Math.min(
          selection.top >= REACTION_BAR.height + 16 ? selection.top - REACTION_BAR.height - 8 : selection.top + selection.height + 8,
          selection.area - REACTION_BAR.height - 8,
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
              <IconButton icon="arrow-back" label="Back" size={40} onPress={() => router.navigate('/')} />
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
                      {formatAgo(partnerStatus.at, now)}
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
            areaHeight.current = e.nativeEvent.layout.height;
            setSelection(null);
          }}
        >
          {!messages ? (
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
            <Animated.FlatList
              // The others glide up to make place.
              itemLayoutAnimation={away ? undefined : GLIDE}
              // Scrolled up, what you're reading stays where it is.
              maintainVisibleContentPosition={away ? { minIndexForVisible: 0 } : undefined}
              ref={list}
              inverted
              // Not measured yet: go near it first, then exactly there.
              onScrollToIndexFailed={({ index, averageItemLength }) => {
                // Looking for one far up: it comes back here on its own until it's there.
                if (seeking) return list.current?.scrollToEnd({ animated: false });
                list.current?.scrollToOffset({ offset: index * averageItemLength, animated: true });
                setTimeout(() => list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true }), 350);
              }}
              maxToRenderPerBatch={seeking ? 40 : undefined}
              updateCellsBatchingPeriod={seeking ? 16 : undefined}
              onViewableItemsChanged={onVisible}
              onScrollBeginDrag={() => setSeeking(null)}
              data={messages}
              CellRendererComponentStyle={({ item }) => heightOf(item.id)}
              extraData={heightOf}
              keyExtractor={(m) => m.id}
              contentContainerStyle={s.list}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              onScroll={onScroll}
              scrollEventThrottle={16}
              onEndReached={() => (seeking ? undefined : void chat.loadMore())}
              onEndReachedThreshold={0.5}
              // Upside down, so this is under the newest message. Further up it would only push things around.
              ListHeaderComponent={
                <>
                  <TypingHearts kind="typing" gap={typingGap} on={chat.partnerDoes === 'typing' && !away} />
                  <TypingHearts kind="recording" gap={typingGap} on={chat.partnerDoes === 'recording' && !away} />
                </>
              }
              ListHeaderComponentStyle={s.typing}
              ListFooterComponent={chat.hasMore ? <ActivityIndicator color={colors.rose} style={{ margin: 16 }} /> : undefined}
              renderItem={({ item, index }) => {
                const older = messages[index + 1];
                const newer = messages[index - 1];
                const day = formatDay(item.createdAt, new Date(today));
                return (
                  <Bubble
                    message={item}
                    day={!older || formatDay(older.createdAt, new Date(today)) !== day ? day : null}
                    first={!older || !sameGroup(older, item)}
                    last={!newer || !sameGroup(item, newer)}
                    mark={chat.marks(item)}
                    partner={name}
                    selected={selected?.id === item.id}
                    found={found === item.id}
                    animate={chat.isNew(item)}
                    {...row}
                  />
                );
              }}
            />
          )}

          {seeking ? (
            <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)} style={s.seeking} pointerEvents="none">
              <View style={s.seekingPill}>
                <ActivityIndicator color={colors.rose} size="small" />
                <Text style={s.seekingText}>Going back to it</Text>
              </View>
            </Animated.View>
          ) : null}

          {fresh && !selected ? (
            <Animated.View entering={ZoomIn.duration(180)} exiting={ZoomOut.duration(140)} style={s.fresh} pointerEvents="box-none">
              <Pressable
                onPress={toNewest}
                accessibilityRole="button"
                hitSlop={8}
                style={({ pressed }) => [s.freshButton, { opacity: pressed ? 0.7 : 1 }]}
              >
                <Text style={s.freshText}>{fresh === 1 ? '1 new message' : `${fresh} new messages`}</Text>
                <Icon name="arrow-down" size={16} color={colors.white} />
              </Pressable>
            </Animated.View>
          ) : !selected ? (
            <Animated.View style={[s.down, downStyle]} pointerEvents={away ? 'auto' : 'none'}>
              <Press onPress={toNewest} accessibilityRole="button" accessibilityLabel="Newest messages" hitSlop={10} style={s.downButton}>
                <Icon name="chevron-double-down" size={20} color={colors.rose} />
              </Press>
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

        <AnswerBar
          kind={editing ? 'edit' : replyTo ? 'reply' : null}
          to={replyTo ? (replyTo.fromMe ? 'yourself' : name) : undefined}
          text={(editing ? editing.message.text : replyTo?.text) ?? (replyTo?.voice ? 'Voice message' : 'Photo')}
          onClose={() => (editing ? stopEditing() : setReplyTo(null))}
        />
        <Composer
          ref={composer}
          onSend={send}
          onPhoto={(source) => void addPhotos(source)}
          onVoice={sendVoice}
          onRecording={chat.tellRecording}
          onType={onType}
        />
      </KeyboardAvoidingView>
    </View>
  );
}

const GLIDE = LinearTransition.duration(200).easing(Easing.out(Easing.quad));
const popIn = (side: number) => () => {
  'worklet';
  const t = { duration: 240, easing: Easing.out(Easing.cubic) };
  return {
    initialValues: { opacity: 0, transform: [{ translateX: 14 * side }, { translateY: 12 }, { scale: 0.96 }] },
    animations: {
      opacity: withTiming(1, t),
      transform: [{ translateX: withTiming(0, t) }, { translateY: withTiming(0, t) }, { scale: withTiming(1, t) }],
    },
  };
};
/** New messages come in softly from their own side. */
const popInRight = popIn(1);
const popInLeft = popIn(-1);

const sameGroup = (a: ChatMessage, b: ChatMessage) =>
  a.fromMe === b.fromMe &&
  Date.parse(b.createdAt) - Date.parse(a.createdAt) < GROUP_MS &&
  formatDay(a.createdAt) === formatDay(b.createdAt);

type BubbleProps = {
  message: ChatMessage;
  day: string | null;
  first: boolean;
  last: boolean;
  mark: Mark;
  partner: string;
  selected: boolean;
  found: boolean;
  animate: boolean;
  onPress: (m: ChatMessage) => void;
  onHold: (m: ChatMessage, bubble: ViewRef | null) => void;
  onReply: (m: ChatMessage) => void;
  onQuote: (id: string) => void;
  onListen: (m: ChatMessage) => void;
};

/** How long the message you jumped to stays lit: getting there, and a good second to see it. */
const FOUND_MS = 1500;

/** This many messages up, it's a nice glide. Further, it goes there at once. */
const NEAR = 40;

const PHOTO_MAX = { width: 220, height: 280 };

const Bubble = memo(function Bubble({
  message: m,
  day,
  first,
  last,
  mark,
  partner,
  selected,
  found,
  animate,
  onPress,
  onHold,
  onReply,
  onQuote,
  onListen,
}: BubbleProps) {
  const mine = m.fromMe;
  const k = m.photo ? Math.min(PHOTO_MAX.width / m.photo.width, PHOTO_MAX.height / m.photo.height) : 1;
  /** A photo without words: the time lies on it. */
  const bare = !!m.photo && !m.text;
  const quote = m.replyTo;
  const box = useRef<ViewRef>(null);
  const hold = () => onHold(m, box.current);
  return (
    <Animated.View entering={animate ? (mine ? popInRight : popInLeft) : undefined}>
      {day ? <Text style={s.day}>{day}</Text> : null}
      <SwipeToReply enabled={!m.state} onReply={() => onReply(m)}>
        {/* Holding beside the bubble counts too. A tap there only closes the keyboard, as anywhere in the list. */}
        <Pressable
          onPress={() => Keyboard.dismiss()}
          onLongPress={hold}
          delayLongPress={300}
          accessible={false}
          style={[s.line, { alignItems: mine ? 'flex-end' : 'flex-start', marginTop: first ? space(2.5) : 3 }]}
        >
          {selected ? <Animated.View entering={FadeIn.duration(120)} exiting={FadeOut.duration(120)} style={s.highlight} /> : null}
          {found && !selected ? (
            <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(600)} style={s.highlight} />
          ) : null}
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
                m.voice && s.voiceBubble,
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
                  {quote.fromMe || partner ? (
                    <Text style={s.quoteName} numberOfLines={1}>
                      {quote.fromMe ? 'You' : partner}
                    </Text>
                  ) : null}
                  <Text style={[s.quoteText, tallText(quote.text ?? '', 14)]} numberOfLines={2}>
                    {quote.text ?? (quote.voice ? 'Voice message' : 'Photo')}
                  </Text>
                </Pressable>
              ) : null}
              {m.photo ? (
                <Picture
                  of="messages"
                  id={m.id}
                  size="thumb"
                  localUri={m.localUri}
                  style={{
                    width: Math.max(90, m.photo.width * k),
                    height: Math.max(90, m.photo.height * k),
                    backgroundColor: colors.blush,
                    borderRadius: R - PHOTO_FRAME,
                  }}
                  contentFit="cover"
                  transition={m.localUri ? 0 : 150}
                />
              ) : null}
              {m.voice ? (
                <VoiceBubble id={m.id} voice={m.voice} mine={mine} localUri={m.localUri} onListen={() => onListen(m)} onLongPress={hold}>
                  <Meta message={m} mark={mark} />
                </VoiceBubble>
              ) : (
                /* The time sits next to a short text, and on its own line when there's no room. */
                <View style={bare ? s.photoMeta : [s.textRow, m.photo && [s.captionRow, { maxWidth: Math.max(90, m.photo.width * k) }]]}>
                  {bare ? null : (
                    <LinkedText style={[s.text, tallText(m.text ?? '', 16)]} onLongPress={hold}>
                      {m.text ?? ''}
                    </LinkedText>
                  )}
                  <View style={bare ? null : s.beside}>
                    <Meta message={m} mark={mark} />
                  </View>
                </View>
              )}
            </Pressable>
            {/* On the corner, out of the line: there it made the bubble too narrow for its own time. */}
            {m.saved ? (
              <Animated.View
                entering={ZoomIn.duration(160)}
                exiting={ZoomOut.duration(120)}
                style={[s.saved, mine ? { left: -7 } : { right: -7 }]}
              >
                <Icon name="bookmark" size={10} color={colors.rose} />
              </Animated.View>
            ) : null}
            <ReactionPill theirs={m.reactions.theirs} mine={m.reactions.mine} />
          </View>
          {m.state === 'failed' ? (
            <Text style={s.failed} onPress={() => onPress(m)} suppressHighlighting>
              Not sent. Tap to try again
            </Text>
          ) : null}
        </Pressable>
      </SwipeToReply>
    </Animated.View>
  );
});

const MARKS = { waiting: 'Sending', sent: 'Sent', arrived: 'Arrived', seen: 'Seen' };

/** The time, and on your own messages the checks: one is sent, two arrived, two pink ones seen. */
function Meta({ message: m, mark }: { message: ChatMessage; mark: Mark }) {
  const color = m.photo && !m.text ? colors.muted : m.fromMe ? 'rgba(58,31,42,0.62)' : colors.muted;
  const seen = colors.roseDark;
  return (
    <View style={s.meta}>
      <Text style={[s.time, { color }]}>{(m.edited ? 'Edited ' : '') + formatTime(m.createdAt)}</Text>
      {!m.fromMe ? null : m.state === 'failed' || mark === 'waiting' ? (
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
/** The bubble's color around a photo. */
const PHOTO_FRAME = 4;

/** The header line's own color, see-through: fading from plain `transparent` passes through gray. */
const CLEAR = `${colors.line}00`;

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  header: {
    paddingHorizontal: space(4),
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
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
    ...shadow.card,
  },
  fresh: { position: 'absolute', left: 0, right: 0, bottom: space(3), alignItems: 'center' },
  freshButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(1.5),
    height: 38,
    paddingHorizontal: space(4),
    borderRadius: 19,
    backgroundColor: colors.rose,
    ...shadow.float,
  },
  seeking: { position: 'absolute', left: 0, right: 0, top: space(3), alignItems: 'center' },
  seekingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(2),
    height: 38,
    paddingHorizontal: space(4),
    borderRadius: 19,
    backgroundColor: colors.white,
    ...shadow.float,
  },
  seekingText: { fontSize: 14, fontWeight: '700', color: colors.ink },
  freshText: { fontSize: 14, fontWeight: '800', color: colors.white },
  barSpot: { position: 'absolute' },
  title: { fontSize: 23, fontWeight: '800', color: colors.ink },
  fading: { transitionProperty: 'color', transitionDuration: 350 },
  status: { flexDirection: 'row', alignItems: 'center', gap: space(1.5) },
  statusText: { fontSize: 13, fontWeight: '700', color: colors.ink },
  statusAgo: { fontSize: 11, color: colors.muted },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(8) },
  emptyTitle: { fontSize: 18, fontWeight: '800', color: colors.ink, marginTop: space(3), marginBottom: space(1) },
  list: { paddingHorizontal: space(4), paddingVertical: space(3) },
  /** Over the messages, for the little hearts. */
  typing: { zIndex: 1 },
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
  // The hearts of the one that's playing float out of it.
  voiceBubble: { overflow: 'visible', paddingLeft: 10, paddingRight: 13, paddingTop: 8, paddingBottom: 6 },
  photoBubble: { paddingHorizontal: PHOTO_FRAME, paddingVertical: PHOTO_FRAME },
  textRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'flex-end', columnGap: 7 },
  captionRow: { paddingHorizontal: 10, paddingTop: 6, paddingBottom: 4 },
  // A percentage is a bit more while the bubble is being measured than in the finished one. Without that
  // room a rounding error could push the time to a second line the bubble has no height for.
  beside: { marginLeft: '2%' },
  // Never squeezed to fit the time beside it: the height was measured for this width.
  text: { flexGrow: 1, flexShrink: 0, maxWidth: '100%', fontSize: 16, lineHeight: 22, color: colors.ink },
  // A little white pill on the photo.
  photoMeta: {
    position: 'absolute',
    right: PHOTO_FRAME + 7,
    bottom: PHOTO_FRAME + 7,
    height: 24,
    justifyContent: 'center',
    paddingHorizontal: 9,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.94)',
  },
  saved: {
    position: 'absolute',
    top: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.cream,
    ...shadow.card,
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
  quoteName: { fontSize: 12, fontWeight: '800', color: colors.roseDark },
  quoteText: { fontSize: 14, lineHeight: 19, color: colors.ink, opacity: 0.9 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  time: { fontSize: 11 },
  failed: { fontSize: 12, fontWeight: '600', color: colors.danger, marginTop: 3, marginHorizontal: space(2) },
});
