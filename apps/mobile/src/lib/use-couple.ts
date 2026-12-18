import type { CoupleInfo } from '@lockheart/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { api } from './api';
import { refreshWidget } from './widget';
import { widgetDataFromCouple } from './widget-data';

/** Couple info (partner, distance, countdown), refetched whenever the screen gains focus. */
export function useCouple() {
  const [couple, setCouple] = useState<CoupleInfo | null>(null);
  const [error, setError] = useState<unknown>(null);

  const reload = useCallback(async () => {
    try {
      const c = await api.couple();
      setCouple(c);
      setError(null);
      void refreshWidget(widgetDataFromCouple(c));
      return c;
    } catch (err) {
      setError(err);
      return null;
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return { couple, error, reload };
}
