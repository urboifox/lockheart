import type { CoupleInfo } from '@lockheart/shared';
import { getJson, setJson } from './kv';

/** What the home screen widget shows. Cached so the widget can render offline. */
export type WidgetData = {
  paired: boolean;
  partnerName: string | null;
  distanceKm: number | null;
  countdownDate: string | null;
  countdownLabel: string | null;
  updatedAt: string;
};

const KEY = 'widgetData';

export const loadWidgetData = () => getJson<WidgetData>(KEY);
export const saveWidgetData = (d: WidgetData | null) => setJson(KEY, d);

export function widgetDataFromCouple(c: CoupleInfo | null): WidgetData {
  return {
    paired: !!c?.partner,
    partnerName: c?.partner?.displayName ?? null,
    distanceKm: c?.distanceKm ?? null,
    countdownDate: c?.countdown.date ?? null,
    countdownLabel: c?.countdown.label ?? null,
    updatedAt: new Date().toISOString(),
  };
}

/** Days from today (phone's local date) until YYYY-MM-DD. */
export function daysUntilLocal(isoDate: string, now = new Date()): number {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const target = new Date(y, m - 1, d).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((target - today) / 86_400_000);
}

export function formatDistance(km: number | null): string {
  if (km == null) return '—';
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 100) return `${km.toFixed(1)} km`;
  return `${Math.round(km).toLocaleString()} km`;
}
