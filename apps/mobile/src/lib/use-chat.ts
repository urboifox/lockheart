import type { ChatEvent, Message, Reaction } from '@lockheart/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { api, ApiRequestError, errorMessage } from './api';
import { loadChat, saveChat } from './chat-cache';
import { onChatPing } from './live';
import type { PhotoToSend } from './photo-picks';
import { toast } from './toast';
import { usePoll } from './use-poll';
import { openMessage } from './crypt/items';
import { useSocket } from './use-socket';
import { uuid } from './uuid';
import { canVoice } from './voice';
import { fetchVoice, keepVoice, voiceOnPhone } from './voice-files';

/** A message on screen: one from the server, or one still on its way there. */
export type ChatMessage = Message & { state?: 'sending' | 'failed'; localUri?: string };

/** How far your own message got. `waiting`: not on the server yet. */
export type Mark = 'waiting' | 'sent' | 'arrived' | 'seen';

/** One check stays at least this long before it can turn pink, or with both of you in the chat you'd never see it. */
const SENT_MS = 900;

const POLL_MS = 3000;
/** While you write, your partner's phone hears it again this often. */
const TYPING_AGAIN_MS = 2500;
const sentSound = () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  if (canVoice) void (require('./sent-sound') as typeof import('./sent-sound')).playSent();
};

/** Going back to an old message: as many at once as the server gives. */
const BIG_PAGE = 100;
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
  const [cached] = useState(loadChat);
  const [items, setItems] = useState<Message[] | null>(cached?.items ?? null);
  const [outbox, setOutbox] = useState<ChatMessage[]>([]);
  // The server's cursor is the oldest message you have.
  const [cursor, setCursor] = useState<string | null>(cached?.items.at(-1)?.id ?? null);
  const [partnerReadAt, setPartnerReadAt] = useState<string | null>(cached?.readAt ?? null);
  const [partnerDeliveredAt, setPartnerDeliveredAt] = useState<string | null>(cached?.deliveredAt ?? null);
  const [partnerHere, setPartnerHere] = useState(false);
  /** The same over the live line, so it's right at once. */
  const [partnerLive, setPartnerLive] = useState(false);
  /** Messages that were sent just now: one check, whatever your partner did already. */
  const [justSent, setJustSent] = useState<Record<string, true>>({});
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
  /** Scrolled up: new messages aren't on your screen, so they're not seen yet. */
  const away = useRef(false);
  const queue = useRef(Promise.resolve());
  const arriving = useRef(Promise.resolve());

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
  const inChat = () => visible.current && AppState.currentState === 'active';
  const looking = () => inChat() && !away.current;

  const newestTheirs = useRef<string | null>(null);
  /** The newest `refresh` below, for whatever happens later. */
  const latest = useRef(async () => {});

  // The live line: your partner's typing, and news right when it happens. The poll above stays as a safety net.
  const [partnerDoes, setPartnerDoes] = useState<'typing' | 'recording' | null>(null);
  const { state: line, say } = useSocket<{ typing?: boolean; recording?: boolean; looking?: boolean; read?: true }, ChatEvent>(
    '/touch?room=chat',
    {
      open: () => {
        say({ looking: !away.current });
        // Whatever happened while the line was down.
        void latest.current();
      },
      event: (event) => {
        if (event.type === 'typing') return setPartnerDoes(!event.typing ? null : event.recording ? 'recording' : 'typing');
        if (event.type === 'message') {
          // One after the other: a short one isn't opened before a long one that came first.
          arriving.current = arriving.current.then(async () => {
            const message = await openMessage(event.message);
            // Answers already on their way don't have it yet.
            version.current++;
            setItems((prev) => prev && [message, ...prev.filter((m) => m.id !== message.id)]);
            setPartnerDoes(null);
            newestTheirs.current = message.id;
            if (looking()) {
              lastRead.current = message.id;
              say({ read: true });
            }
          });
          return;
        }
        if (event.type === 'marks') {
          setPartnerReadAt(event.readAt);
          return setPartnerDeliveredAt(event.deliveredAt);
        }
        if (event.type === 'here') return setPartnerLive(event.here);
        void latest.current();
      },
      lost: () => {
        setPartnerDoes(null);
        setPartnerLive(false);
      },
    },
  );
  /** Tells your partner you saw their newest message, if you did. Over the live line when it's there: that's faster. */
  const markRead = async () => {
    const id = newestTheirs.current;
    if (!id || id === lastRead.current || !looking()) return;
    lastRead.current = id;
    if (line === 'open') return say({ read: true });
    try {
      await api.readMessages();
    } catch (err) {
      lastRead.current = null;
      throw err;
    }
  };

  const refresh = async () => {
    const v = version.current;
    const n = ++asked.current;
    try {
      const page = await api.messages({ here: inChat(), read: looking() });
      setError(null);
      setPartnerHere(page.partnerHere && inChat());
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
      newestTheirs.current = page.items.find((m) => !m.fromMe)?.id ?? null;
      await markRead();
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  usePoll(() => void refresh(), POLL_MS);

  useEffect(() => {
    latest.current = refresh;
  });
  useEffect(() => onChatPing(() => void latest.current()), []);

  /** You scrolled up, or came back down to the newest message. */
  const setAway = (next: boolean) => {
    if (away.current === next) return;
    away.current = next;
    say({ looking: !next });
    void markRead().catch(() => {});
  };

  // Voice messages come to the phone by themselves, the newest first.
  useEffect(() => {
    if (!items || !canVoice) return;
    let gone = false;
    void (async () => {
      for (const m of items) {
        if (gone) return;
        if (m.voice && !voiceOnPhone(m.id)) await fetchVoice(m.id).catch(() => {});
      }
    })();
    return () => {
      gone = true;
    };
  }, [items]);

  // Kept on the phone a moment after things settle.
  useEffect(() => {
    if (!items) return;
    const timer = setTimeout(() => saveChat({ items, readAt: partnerReadAt, deliveredAt: partnerDeliveredAt }), 800);
    return () => clearTimeout(timer);
  }, [items, partnerReadAt, partnerDeliveredAt]);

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

  const repeat = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  /** Your partner sees that you're talking. `sent`: the message is on its way, and takes the place of it. */
  const tellRecording = useCallback(
    (now: 'on' | 'off' | 'sent') => {
      clearInterval(repeat.current);
      if (now === 'off') say({ typing: false });
      if (now !== 'on') return;
      const tell = () => say({ typing: true, recording: true });
      tell();
      repeat.current = setInterval(tell, TYPING_AGAIN_MS);
    },
    [say],
  );
  useEffect(() => () => clearInterval(repeat.current), []);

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

  /** Where older ones start. Opened without a connection there's no cursor yet: from the oldest one on the phone. */
  const olderFrom = useRef<string | null>(null);
  useEffect(() => {
    olderFrom.current = cursor ?? items?.at(-1)?.id ?? null;
  }, [cursor, items]);
  /** Loads older messages until this one is there. False if it isn't anywhere; throws without a connection. */
  const loadUntil = async (id: string): Promise<boolean> => {
    while (loadingMore.current) await new Promise((done) => setTimeout(done, 60));
    loadingMore.current = true;
    const older: ChatMessage[] = [];
    let before = olderFrom.current;
    try {
      while (before && !older.some((m) => m.id === id)) {
        const page = await api.messages({ before, limit: BIG_PAGE });
        older.push(...page.items);
        before = page.nextCursor;
      }
    } finally {
      // What did arrive stays, even if the connection broke halfway.
      if (older.length) {
        setItems((prev) => {
          const known = new Set(prev?.map((m) => m.id));
          return [...(prev ?? []), ...older.filter((m) => !known.has(m.id))];
        });
        setCursor(before);
      }
      loadingMore.current = false;
    }
    return older.some((m) => m.id === id);
  };

  const deliver = (msg: ChatMessage) => {
    const send = async () => {
      try {
        const sent =
          msg.localUri && msg.voice
            ? await api.sendVoice(msg.id, msg.localUri, msg.voice, msg.replyTo?.id)
            : msg.localUri
              ? await api.sendPhoto(msg.id, { uri: msg.localUri, ...msg.photo! }, msg.text, msg.replyTo?.id)
              : await api.sendMessage(msg.id, msg.text!, msg.replyTo?.id);
        version.current++;
        setJustSent((prev) => ({ ...prev, [sent.id]: true }));
        setTimeout(() => setJustSent(({ [sent.id]: _, ...rest }) => rest), SENT_MS);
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

  const post = (part: Pick<ChatMessage, 'text' | 'photo' | 'voice' | 'localUri' | 'replyTo'>) => {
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
    if (part.voice && part.localUri) void keepVoice(msg.id, part.localUri).catch(() => {});
    setOutbox((prev) => [msg, ...prev]);
    deliver(msg);
  };
  const sendText = (text: string, replyTo: ChatMessage['replyTo']) => {
    post({ text, photo: null, voice: null, replyTo });
    sentSound();
  };
  /** One message each. They show up as soon as they're ready; the first one carries the reply. */
  const sendPhotos = async (photos: PhotoToSend[], replyTo: ChatMessage['replyTo']) => {
    for (const [i, { make, caption }] of photos.entries()) {
      const { uri: localUri, width, height } = await make();
      post({ text: caption || null, photo: { width, height }, voice: null, localUri, replyTo: i ? null : replyTo });
      if (!i) sentSound();
    }
  };
  const sendVoice = ({ uri, ms, wave }: { uri: string; ms: number; wave: number[] }, replyTo: ChatMessage['replyTo']) => {
    post({ text: null, photo: null, voice: { ms, wave, played: false }, localUri: uri, replyTo });
    sentSound();
  };
  /** You listened to your partner's voice message. */
  const played = (msg: ChatMessage) => {
    version.current++;
    setItems((prev) => prev?.map((m) => (m.id === msg.id && m.voice ? { ...m, voice: { ...m.voice, played: true } } : m)) ?? null);
    api.playedVoice(msg.id).catch(() => {});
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
    const show = (now: boolean) => {
      version.current++;
      setItems((prev) => prev?.map((m) => (m.id === msg.id ? { ...m, saved: now } : m)) ?? null);
    };
    show(saved);
    try {
      await api.saveMessage(msg.id, saved);
      version.current++;
    } catch (err) {
      show(!saved);
      throw err;
    }
  };

  const edit = async (msg: ChatMessage, text: string) => {
    const show = (now: Message) => {
      version.current++;
      setItems(
        (prev) =>
          prev?.map((m) => (m.id === now.id ? now : m.replyTo?.id === now.id ? { ...m, replyTo: { ...m.replyTo, text: now.text } } : m)) ??
          null,
      );
    };
    show({ ...msg, text, edited: true });
    try {
      show(await api.editMessage(msg.id, text));
    } catch (err) {
      show(msg);
      throw err;
    }
  };

  const remove = async (msg: ChatMessage) => {
    if (msg.state) {
      setOutbox((prev) => prev.filter((m) => m.id !== msg.id));
      return;
    }
    version.current++;
    setItems((prev) => prev?.filter((m) => m.id !== msg.id) ?? null);
    try {
      await api.deleteMessage(msg.id);
      version.current++;
    } catch (err) {
      version.current++;
      setItems((prev) => [...(prev ?? []), msg].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      throw err;
    }
  };

  const waiting = new Set(outbox.map((m) => m.id));
  const messages: ChatMessage[] | null = items && [
    ...outbox,
    ...items.filter((m) => !waiting.has(m.id)).map((m) => (localUris[m.id] ? { ...m, localUri: localUris[m.id] } : m)),
  ];
  const isNew = (m: ChatMessage) => !!m.state || (openedAt != null && m.createdAt > openedAt);
  const marks = (m: ChatMessage): Mark => {
    if (m.state) return 'waiting';
    if (justSent[m.id]) return 'sent';
    if (partnerReadAt && partnerReadAt >= m.createdAt) return 'seen';
    return partnerDeliveredAt && partnerDeliveredAt >= m.createdAt ? 'arrived' : 'sent';
  };
  return {
    messages,
    marks,
    partnerHere: partnerHere || partnerLive,
    setAway,
    partnerDoes,
    tellTyping,
    tellRecording,
    isNew,
    error,
    hasMore: !!cursor,
    loadMore,
    loadUntil,
    sendText,
    sendPhotos,
    sendVoice,
    played,
    retry,
    react,
    save,
    edit,
    remove,
  };
}
