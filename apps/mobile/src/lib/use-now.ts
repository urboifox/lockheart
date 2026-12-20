import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/**
 * The time, a new one every half minute and when you come back to the app. Pass it to whatever says "5m ago":
 * without it, React keeps the words it worked out the first time.
 */
export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 30_000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') tick();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);
  return now;
}
