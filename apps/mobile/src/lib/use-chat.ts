import type { ChatEvent, Message, Reaction } from '@lockheart/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { api, ApiRequestError, errorMessage } from './api';
import { onChatPing } from './live';
import { preparePhoto } from './photo-upload';
import { toast } from './toast';
import { usePoll } from './use-poll';
import { useSocket } from './use-socket';
import { uuid } from './uuid';

/** A message on screen: one from the server, or one still on its way there. */
export type ChatMessage = Message & { state?: 'sending' | 'failed'; localUri?: string };

/** How far your own message got. */
export type Mark = 'sent' | 'arrived' | 'seen';

const POLL_MS = 3000;
/** While you write, your partner's phone hears it again this often. */
const TYPING_AGAIN_MS = 2500;
/** This long without a letter and you're not typing anymore. */
const TYPING_STOP_MS = 4000;

/** The same objects for messages that didn't change, so only the changed ones are drawn again. */
function keepSame(prev: Message[] | null, next: Message[]): Message[] {
  if (!prev) return next;
  const before = new Map(prev.map((m) => [m.id, m]));
  const merged = next.map((m) => {
    const old = before.get(m.id);
    return old && JSON.stringify(old) === JSON.stringify(m) ? old : m;
  });
  return merged.length === prev.length && merged.every((m, i) => m === prev[i]) ? prev : merged;
}

/** The conversation, newest first. Your own messages appear at once and are sent in order behind the scenes. */
export function useChat() {
  const [items, setItems] = useState<Message[] | null>(null);
  const [outbox, setOutbox] = useState<ChatMessage[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [partnerReadAt, setPartnerReadAt] = useState<string | null>(null);
  const [partnerDeliveredAt, setPartnerDeliveredAt] = useState<string | null>(null);
  const [partnerHere, setPartnerHere] = useState(false);
  /** The newest message when the chat was opened. Newer ones move in, these are just there. */
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Photos you just sent keep showing from the phone instead of being downloaded again.
  const [localUris, setLocalUris] = useState<Record<string, string>>({});
  const version = useRef(0);
  /** Numbers the requests, so a slow old answer never replaces a newer one. */
  const asked = useRef(0);
  const shown = useRef(0);
  const loadingMore = useRef(false);
  const lastRead = useRef<string | null>(null);
  const visible = useRef(false);
  const queue = useRef(Promise.resolve());

  // Before usePoll below, so its first request already says you're here.
  useFocusEffect(
    useCallback(() => {
      visible.current = true;
      const leave = () => {
        setPartnerHere(false);
        api.leaveChat().catch(() => {});
      };
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'background') leave();
      });
      return () => {
        visible.current = false;
        sub.remove();
        leave();
      };
    }, []),
  );
  /** On screen and the app is open. A push can also refresh the chat while the phone is in a pocket. */
  const looking = () => visible.current && AppState.currentState === 'active';

  const refresh = async () => {
    const v = version.current;
    const n = ++asked.current;
    try {
      const page = await api.messages({ here: looking() });
      setError(null);
      setPartnerHere(page.partnerHere && looking());
      // A message was sent or deleted while this was loading: it may be missing here, so skip it.
      if (v !== version.current || n < shown.current) return;
      shown.current = n;
      setOpenedAt((at) => at ?? page.items[0]?.createdAt ?? '');
      setPartnerReadAt(page.partnerReadAt);
      setPartnerDeliveredAt(page.partnerDeliveredAt);
      const oldest = page.items[page.items.length - 1];
      setItems((prev) => {
        const overlaps = !!oldest && !!prev?.some((m) => m.id === oldest.id);
        if (!prev || !overlaps || !page.nextCursor) {
          setCursor(page.nextCursor);
          return keepSame(prev, page.items);
        }
        const at = prev.findIndex((m) => m.id === oldest.id);
        return keepSame(prev, [...page.items, ...prev.slice(at + 1)]);
      });
      const newest = page.items.find((m) => !m.fromMe);
      if (newest && newest.id !== lastRead.current && looking()) {
        await api.readMessages();
        lastRead.current = newest.id;
      }
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  usePoll(() => void refresh(), POLL_MS);

  const latest = useRef(refresh);
  useEffect(() => {
    latest.current = refresh;
  });
  useEffect(() => onChatPing(() => void latest.current()), []);

  // The live line: your partner's typing, and news right when it happens. The poll above stays as a safety net.
  const [partnerTyping, setPartnerTyping] = useState(false);
  const { say } = useSocket<{ typing: boolean }, ChatEvent>('/touch?room=chat', {
    open: () => {},
    event: (event) => {
      if (event.type === 'typing') return setPartnerTyping(event.typing);
      if (event.type === 'message') {
        // Answers already on their way don't have it yet.
        version.current++;
        setItems((prev) => prev && [event.message, ...prev.filter((m) => m.id !== event.message.id)]);
        setPartnerTyping(false);
      }
      void refresh();
    },
    lost: () => setPartnerTyping(false),
  });
  const toldTyping = useRef(0);
  const stopTyping = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** `sent`: the message is on its way, and that already says you're done. */
  const tellTyping = useCallback(
    (typing: boolean, sent = false) => {
      clearTimeout(stopTyping.current);
      if (typing) {
        if (Date.now() - toldTyping.current > TYPING_AGAIN_MS) {
          toldTyping.current = Date.now();
          say({ typing: true });
        }
        stopTyping.current = setTimeout(() => {
          toldTyping.current = 0;
          say({ typing: false });
        }, TYPING_STOP_MS);
      } else {
        if (toldTyping.current && !sent) say({ typing: false });
        toldTyping.current = 0;
      }
    },
    [say],
  );

  const loadMore = async () => {
    if (!cursor || loadingMore.current) return;
    loadingMore.current = true;
    try {
      const page = await api.messages({ before: cursor });
      setItems((prev) => [...(prev ?? []), ...page.items.filter((m) => !prev?.some((p) => p.id === m.id))]);
      setCursor(page.nextCursor);
    } catch {
      // Try again on the next scroll.
    } finally {
      loadingMore.current = false;
    }
  };

  const deliver = (msg: ChatMessage) => {
    const send = async () => {
      try {
        const sent = msg.localUri
          ? await api.sendPhoto(msg.id, msg.localUri, msg.replyTo?.id)
          : await api.sendMessage(msg.id, msg.text!, msg.replyTo?.id);
        version.current++;
        setItems((prev) => [sent, ...(prev ?? []).filter((m) => m.id !== sent.id)]);
        setOutbox((prev) => prev.filter((m) => m.id !== msg.id));
      } catch (err) {
        if (!(err instanceof ApiRequestError && err.status === 0)) toast(errorMessage(err), true);
        setOutbox((prev) => prev.map((m) => (m.id === msg.id ? { ...m, state: 'failed' } : m)));
      }
    };
    // One after the other, so they arrive in the order you wrote them.
    queue.current = queue.current.then(send);
  };

  const post = (part: Pick<ChatMessage, 'text' | 'photo' | 'localUri' | 'replyTo'>) => {
    const msg: ChatMessage = {
      id: uuid(),
      fromMe: true,
      createdAt: new Date().toISOString(),
      state: 'sending',
      edited: false,
      reactions: { mine: null, theirs: null },
      saved: false,
      ...part,
    };
    if (part.localUri) setLocalUris((prev) => ({ ...prev, [msg.id]: part.localUri! }));
    setOutbox((prev) => [msg, ...prev]);
    deliver(msg);
  };
  const sendText = (text: string, replyTo: ChatMessage['replyTo']) => post({ text, photo: null, replyTo });
  const sendPhoto = async (uri: string, replyTo: ChatMessage['replyTo']) => {
    const { uri: localUri, width, height } = await preparePhoto(uri);
    post({ text: null, photo: { width, height }, localUri, replyTo });
  };

  const retry = (msg: ChatMessage) => {
    setOutbox((prev) => prev.map((m) => (m.id === msg.id ? { ...m, state: 'sending' } : m)));
    deliver(msg);
  };

  /** Shows at once; goes back if it couldn't be saved. */
  const react = async (msg: ChatMessage, reaction: Reaction | null) => {
    const show = (mine: Reaction | null) => {
      // Also skips any answer that left the server before this.
      version.current++;
      setItems((prev) => prev?.map((m) => (m.id === msg.id ? { ...m, reactions: { ...m.reactions, mine } } : m)) ?? null);
    };
    show(reaction);
    try {
      await api.react(msg.id, reaction);
      version.current++;
    } catch (err) {
      show(msg.reactions.mine);
      throw err;
    }
  };

  const save = async (msg: ChatMessage, saved: boolean) => {
    await api.saveMessage(msg.id, saved);
    version.current++;
    setItems((prev) => prev?.map((m) => (m.id === msg.id ? { ...m, saved } : m)) ?? null);
  };

  const edit = async (msg: ChatMessage, text: string) => {
    const saved = await api.editMessage(msg.id, text);
    version.current++;
    setItems(
      (prev) =>
        prev?.map((m) =>
          m.id === saved.id ? saved : m.replyTo?.id === saved.id ? { ...m, replyTo: { ...m.replyTo, text: saved.text } } : m,
        ) ?? null,
    );
  };

  const remove = async (msg: ChatMessage) => {
    if (msg.state) {
      setOutbox((prev) => prev.filter((m) => m.id !== msg.id));
      return;
    }
    await api.deleteMessage(msg.id);
    version.current++;
    setItems((prev) => prev?.filter((m) => m.id !== msg.id) ?? null);
  };

  const waiting = new Set(outbox.map((m) => m.id));
  const messages: ChatMessage[] | null = items && [
    ...outbox,
    ...items.filter((m) => !waiting.has(m.id)).map((m) => (localUris[m.id] ? { ...m, localUri: localUris[m.id] } : m)),
  ];
  const isNew = (m: ChatMessage) => !!m.state || (openedAt != null && m.createdAt > openedAt);
  const marks = (m: ChatMessage): Mark =>
    partnerReadAt && partnerReadAt >= m.createdAt ? 'seen' : partnerDeliveredAt && partnerDeliveredAt >= m.createdAt ? 'arrived' : 'sent';
  return {
    messages,
    marks,
    partnerHere,
    partnerTyping,
    tellTyping,
    isNew,
    error,
    hasMore: !!cursor,
    loadMore,
    sendText,
    sendPhoto,
    retry,
    react,
    save,
    edit,
    remove,
  };
}
