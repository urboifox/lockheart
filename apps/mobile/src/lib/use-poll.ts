import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';

/** Runs `fn` when the screen is shown, then every `ms` while it stays on screen and the app is open. */
export function usePoll(fn: () => void, ms: number) {
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  });
  useFocusEffect(
    useCallback(() => {
      const tick = () => {
        if (AppState.currentState === 'active') latest.current();
      };
      latest.current();
      const timer = setInterval(tick, ms);
      const sub = AppState.addEventListener('change', tick);
      return () => {
        clearInterval(timer);
        sub.remove();
      };
    }, [ms]),
  );
}
