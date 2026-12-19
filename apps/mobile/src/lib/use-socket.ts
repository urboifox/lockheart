import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { API_URL } from './config';
import { getToken } from './session';

const STILL_HERE_MS = 4000;
/** The server's close code when this account opened it somewhere else too. */
const REPLACED = 4000;

/** React Native takes headers as a third argument; the web types don't know it. */
const Socket = WebSocket as unknown as new (url: string, protocols: string[], options: { headers: Record<string, string> }) => WebSocket;

type Handlers<Event> = {
  open: () => void;
  event: (event: Event) => void;
  /** The line dropped. `left`: because you went away yourself, not the connection. */
  lost: (left: boolean) => void;
};

/** The live line to your partner's phone: open while the screen is on and the app is in front, and it comes back by itself. */
export function useSocket<Message, Event>(path: string, on: Handlers<Event>, wantedNow = true) {
  const [state, setState] = useState<'connecting' | 'open' | 'elsewhere'>('connecting');
  const handlers = useRef(on);
  useEffect(() => {
    handlers.current = on;
  });
  const socket = useRef<WebSocket | null>(null);
  const say = useCallback((message: Message | Record<string, never>) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(message));
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!wantedNow) return;
      let wanted = AppState.currentState !== 'background';
      let over = false;
      let tries = 0;
      let retry: ReturnType<typeof setTimeout> | undefined;

      const connect = async () => {
        clearTimeout(retry);
        const token = await getToken();
        if (!token || !wanted || over || socket.current) return;
        const ws = new Socket(`${API_URL.replace(/^http/, 'ws')}${path}`, [], { headers: { Authorization: `Bearer ${token}` } });
        socket.current = ws;
        ws.onopen = () => {
          if (socket.current !== ws) return;
          tries = 0;
          setState('open');
          handlers.current.open();
        };
        ws.onmessage = (e) => {
          if (socket.current === ws) handlers.current.event(JSON.parse(String(e.data)) as Event);
        };
        ws.onclose = (e) => {
          if (socket.current !== ws) return;
          socket.current = null;
          handlers.current.lost(false);
          if (e.code === REPLACED) return setState('elsewhere');
          setState('connecting');
          if (wanted) retry = setTimeout(() => void connect(), Math.min(8000, 500 * 2 ** tries++));
        };
      };
      const disconnect = () => {
        clearTimeout(retry);
        const ws = socket.current;
        socket.current = null;
        ws?.close();
        handlers.current.lost(true);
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
    }, [path, say, wantedNow]),
  );

  return { state, say };
}
