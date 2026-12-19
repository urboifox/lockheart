import { useCallback, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'react-native-reanimated';
import { getString, setString } from './kv';
import { findMagic, KISS_AT, SECONDS, type Magic } from './magic';
import type { ChatMessage } from './use-chat';

const KEY = 'magicSeen';
export type Show = { magic: Magic; key: number } | null;

/**
 * Plays a message's effect: yours when you send it, theirs the first time you see it. After a while
 * away only the newest one plays. How far you've seen is kept on the phone.
 */
export function useMagic(messages: ChatMessage[] | null, focused: boolean) {
  const still = useReducedMotion();
  const [show, setShow] = useState<Show>(null);
  /** The night covers the header: its text has to be light. */
  const [dark, setDark] = useState(false);
  const [splash, setSplash] = useState(0);
  /** undefined: not read yet. null: this phone never saved one. */
  const [seen, setSeen] = useState<string | null | undefined>(undefined);
  const key = useRef(0);

  useEffect(() => {
    void getString(KEY).then(setSeen);
  }, []);

  const play = useCallback(
    (magic: Magic | null) => {
      if (!magic || still) return;
      key.current++;
      if (magic === 'love' || magic === 'miss' || magic === 'hug' || magic === 'laugh' || magic === 'party') setSplash((n) => n + 1);
      setShow({ magic, key: key.current });
    },
    [still],
  );

  // Nothing is drawn (or kept in memory) between effects.
  useEffect(() => {
    if (!show) return;
    const end = SECONDS[show.magic] * 1000;
    const timers = [setTimeout(() => setShow(null), end + 80)];
    // Right after the night: the header turns back while the liquid is getting lighter, not before.
    if (show.magic !== 'night') timers.push(setTimeout(() => setDark(false), 700));
    if (show.magic === 'night')
      timers.push(
        setTimeout(() => setDark(true), 1300),
        setTimeout(() => setDark(false), end - 1200),
      );
    if (show.magic === 'kiss') timers.push(...KISS_AT.map((at) => setTimeout(() => setSplash((n) => n + 1), at * 1000)));
    return () => timers.forEach(clearTimeout);
  }, [show]);

  const newest = messages?.find((m) => !m.fromMe)?.createdAt;
  useEffect(() => {
    if (!focused || !newest || seen === undefined || (seen && newest <= seen)) return;
    // The first time there's nothing to compare with: old messages stay quiet.
    const fresh = seen ? messages?.find((m) => !m.fromMe && m.createdAt > seen && findMagic(m.text)) : null;
    // After this render, once the message itself is on screen.
    const timer = setTimeout(() => {
      setSeen(newest);
      void setString(KEY, newest).catch(() => {});
      if (fresh) play(findMagic(fresh.text));
    }, 350);
    return () => clearTimeout(timer);
  }, [focused, newest, seen, messages, play]);

  return { show, dark, splash, play };
}
