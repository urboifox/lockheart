import type { Finger, Ink, TouchEvent } from '@lockheart/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { API_URL } from './config';
import { getToken } from './session';

const SEND_MS = 33;
const STILL_HERE_MS = 4000;
/** The server's close code when this account opened it somewhere else too. */
const REPLACED = 4000;

/** React Native takes headers as a third argument; the web types don't know it. */
const Socket = WebSocket as unknown as new (url: string, protocols: string[], options: { headers: Record<string, string> }) => WebSocket;

/** The live line for Touch, open while the screen is on and the app is in front. */
export function useTouch(on: {
  touch: (at: Finger | null) => void;
  kiss: () => void;
  mode: (draw: boolean) => void;
  hide: (hide: boolean) => void;
  ink: (ink: Ink) => void;
}) {
  const [state, setState] = useState<'connecting' | 'open' | 'elsewhere'>('connecting');
  const [partnerHere, setPartnerHere] = useState(false);
  const handlers = useRef(on);
  useEffect(() => {
    handlers.current = on;
  });
  const socket = useRef<WebSocket | null>(null);
  const finger = useRef<Finger | null>(null);
  const drawing = useRef(false);
  const lastSent = useRef(0);
  const later = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const say = useCallback((message: { at?: Finger | null; draw?: boolean; hide?: boolean; ink?: Ink }) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(message));
  }, []);

  const move = useCallback(
    (at: Finger | null) => {
      finger.current = at;
      const flush = () => {
        clearTimeout(later.current);
        later.current = undefined;
        lastSent.current = Date.now();
        say({ at: finger.current });
      };
      const wait = SEND_MS - (Date.now() - lastSent.current);
      // Lifting goes out right away; moves at most 30 times a second, the last one always.
      if (!at || wait <= 0) flush();
      else later.current ??= setTimeout(flush, wait);
    },
    [say],
  );

  useFocusEffect(
    useCallback(() => {
      let wanted = AppState.currentState !== 'background';
      let over = false;
      let tries = 0;
      let retry: ReturnType<typeof setTimeout> | undefined;

      const lost = () => {
        setPartnerHere(false);
        handlers.current.mode(false);
        handlers.current.touch(null);
      };
      const connect = async () => {
        clearTimeout(retry);
        const token = await getToken();
        if (!token || !wanted || over || socket.current) return;
        const ws = new Socket(`${API_URL.replace(/^http/, 'ws')}/touch`, [], { headers: { Authorization: `Bearer ${token}` } });
        socket.current = ws;
        ws.onopen = () => {
          if (socket.current !== ws) return;
          tries = 0;
          setState('open');
          // The server says so right after, if you two are still playing.
          handlers.current.hide(false);
          if (drawing.current) say({ draw: true });
          if (finger.current) say({ at: finger.current });
        };
        ws.onmessage = (e) => {
          if (socket.current !== ws) return;
          const event = JSON.parse(String(e.data)) as TouchEvent;
          if (event.type === 'partner') {
            setPartnerHere(event.here);
            if (!event.here) {
              handlers.current.mode(false);
              handlers.current.touch(null);
            }
          } else if (event.type === 'touch') handlers.current.touch(event.at);
          else if (event.type === 'mode') handlers.current.mode(event.draw);
          else if (event.type === 'hide') handlers.current.hide(event.hide);
          else if (event.type === 'ink') handlers.current.ink(event.ink);
          else if (event.type === 'kiss') handlers.current.kiss();
        };
        ws.onclose = (e) => {
          if (socket.current !== ws) return;
          socket.current = null;
          lost();
          if (e.code === REPLACED) return setState('elsewhere');
          setState('connecting');
          if (wanted) retry = setTimeout(() => void connect(), Math.min(8000, 500 * 2 ** tries++));
        };
      };
      const disconnect = () => {
        clearTimeout(retry);
        clearTimeout(later.current);
        later.current = undefined;
        const ws = socket.current;
        socket.current = null;
        finger.current = null;
        ws?.close();
        lost();
      };

      void connect();
      const here = setInterval(() => say({}), STILL_HERE_MS);
      const sub = AppState.addEventListener('change', (next) => {
        if (next === 'active') {
          wanted = true;
          void connect();
        } else if (next === 'background') {
          wanted = false;
          setState('connecting');
          disconnect();
        }
      });
      return () => {
        over = true;
        wanted = false;
        clearInterval(here);
        sub.remove();
        disconnect();
      };
    }, [say]),
  );

  /** Whether your own finger draws. Kept for when the line drops and comes back. */
  const setDraw = useCallback(
    (draw: boolean) => {
      drawing.current = draw;
      say({ draw });
    },
    [say],
  );

  /** Hide and seek, on both phones. It starts when the server tells both of you. */
  const setHide = useCallback((hide: boolean) => say({ hide }), [say]);

  /** The next piece of the line you're drawing. */
  const sendInk = useCallback((ink: Ink) => say({ ink }), [say]);

  return { state, partnerHere, move, setDraw, setHide, sendInk };
}
