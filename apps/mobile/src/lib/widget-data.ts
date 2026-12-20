import type { CoupleInfo, Drawing } from '@lockheart/shared';
import { File, Paths } from 'expo-file-system';
import { getJson, setJson } from './kv';

/** What the home screen widgets show. Cached so they can render offline and from the background. */
export type WidgetData = {
  paired: boolean;
  myName: string | null;
  partnerName: string | null;
  distanceKm: number | null;
  countdownDate: string | null;
  countdownLabel: string | null;
  togetherSince: string | null;
  updatedAt: string;
};

/** The partner's newest drawing, for the drawing widget. The image itself is a file (too big for the key store). */
export type WidgetDrawing = { id: string; senderName: string | null; createdAt: string; width: number; height: number };

const KEY = 'widgetData';
const DRAWING_KEY = 'widgetDrawing';
const drawingFile = () => new File(Paths.document, 'widget-drawing.webp');

export const loadWidgetData = () => getJson<WidgetData>(KEY);
export const saveWidgetData = (d: WidgetData | null) => setJson(KEY, d);

export function widgetDataFromCouple(c: CoupleInfo | null, myName: string | null): WidgetData {
  return {
    paired: !!c?.partner,
    myName,
    partnerName: c?.partner ? (c.partner.displayName ?? c.partner.username) : null,
    distanceKm: c?.distanceKm ?? null,
    countdownDate: c?.countdown.date ?? null,
    countdownLabel: c?.countdown.label ?? null,
    togetherSince: c?.togetherSince ?? null,
    updatedAt: new Date().toISOString(),
  };
}

export const loadWidgetDrawing = () => getJson<WidgetDrawing>(DRAWING_KEY);

/** The cached drawing as a data URI for ImageWidget, or null. */
export async function loadWidgetDrawingImage(): Promise<string | null> {
  try {
    const f = drawingFile();
    if (!f.exists) return null;
    return `data:image/webp;base64,${await f.base64()}`;
  } catch {
    return null;
  }
}

export async function saveWidgetDrawing(d: Drawing | null, thumb: Uint8Array | null): Promise<void> {
  const f = drawingFile();
  if (!d || !thumb) {
    if (f.exists) f.delete();
    await setJson(DRAWING_KEY, null);
    return;
  }
  f.create({ overwrite: true });
  await f.write(thumb);
  const meta: WidgetDrawing = { id: d.id, senderName: d.senderName, createdAt: d.createdAt, width: d.width, height: d.height };
  await setJson(DRAWING_KEY, meta);
}

/** Whole days from today (phone's local date) until YYYY-MM-DD. Negative if it's in the past. */
export function daysUntilLocal(isoDate: string, now = new Date()): number {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const target = new Date(y, m - 1, d).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((target - today) / 86_400_000);
}

/** Days since YYYY-MM-DD, counting that first day as day 1. */
export function daysTogether(isoDate: string, now = new Date()): number {
  return Math.max(0, -daysUntilLocal(isoDate, now)) + 1;
}

export function formatDistance(km: number | null): string {
  if (km == null) return '—';
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 100) return `${km.toFixed(1)} km`;
  return `${Math.round(km).toLocaleString()} km`;
}

/** Close enough to count as being together (location fixes are only accurate to ~100 m). */
export const TOGETHER_KM = 0.3;
export const isTogether = (km: number | null) => km != null && km < TOGETHER_KM;

export function formatDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "Today", "12 days ago", "2 years, 3 months ago", "in 5 days". */
export function sinceDate(isoDate: string, now = new Date()): string {
  const days = daysUntilLocal(isoDate, now);
  if (days === 0) return 'Today';
  const n = Math.abs(days);
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const [from, to] = days < 0 ? [new Date(y, m - 1, d), now] : [now, new Date(y, m - 1, d)];
  const months = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth() - (to.getDate() < from.getDate() ? 1 : 0);
  const count = (v: number, unit: string) => `${v} ${unit}${v === 1 ? '' : 's'}`;
  const years = Math.floor(months / 12);
  const span =
    months < 1 ? count(n, 'day') : years < 1 ? count(months, 'month') : count(years, 'year') + (months % 12 ? `, ${count(months % 12, 'month')}` : '');
  return days < 0 ? `${span} ago` : `in ${span}`;
}

export const initial = (name: string | null) => (name?.trim()[0] ?? '?').toUpperCase();
