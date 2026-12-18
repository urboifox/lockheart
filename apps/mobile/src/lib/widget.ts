import type { CoupleInfo } from '@lockheart/shared';
import { createElement } from 'react';
import { requestWidgetUpdate, type WidgetInfo } from 'react-native-android-widget';
import {
  CountdownWidget,
  DistanceWidget,
  DrawingWidget,
  HeartWidget,
  TogetherWidget,
  WIDGETS,
  type HeartWidgetState,
  type WidgetName,
} from '../widget/widgets';
import { api } from './api';
import { API_URL } from './config';
import { syncCountdownReminders } from './reminders';
import { getToken } from './session';
import {
  loadWidgetData,
  loadWidgetDrawing,
  loadWidgetDrawingImage,
  saveWidgetData,
  saveWidgetDrawing,
  widgetDataFromCouple,
  type WidgetData,
  type WidgetDrawing,
} from './widget-data';

type Cache = { data: WidgetData | null; drawing: WidgetDrawing | null; image: string | null };

export async function loadWidgetCache(): Promise<Cache> {
  const [data, drawing, image] = await Promise.all([loadWidgetData(), loadWidgetDrawing(), loadWidgetDrawingImage()]);
  return { data, drawing, image };
}

/** The JSX for one widget. Used by the background task handler and by in-app refreshes. */
export function widgetFor(name: string, info: WidgetInfo, cache: Cache, heart: HeartWidgetState = 'idle') {
  switch (name as WidgetName) {
    case WIDGETS.heart:
      return createElement(HeartWidget, { paired: !!cache.data?.paired, state: heart });
    case WIDGETS.distance:
      return createElement(DistanceWidget, { data: cache.data });
    case WIDGETS.countdown:
      return createElement(CountdownWidget, { data: cache.data });
    case WIDGETS.drawing:
      return createElement(DrawingWidget, { drawing: cache.drawing, image: cache.image, width: info.width, height: info.height });
    case WIDGETS.together:
    default:
      return createElement(TogetherWidget, { data: cache.data });
  }
}

/** Re-renders every placed widget from cached data (no network). */
export async function renderWidgetsFromCache(only?: WidgetName[]): Promise<void> {
  const cache = await loadWidgetCache();
  const names = only ?? (Object.values(WIDGETS) as WidgetName[]);
  for (const name of names) {
    await requestWidgetUpdate({ widgetName: name, renderWidget: (info) => widgetFor(name, info, cache) }).catch(() => {});
  }
}

const meName = async () => {
  const me = await api.me();
  return me.displayName ?? me.username;
};

/**
 * Fetches fresh couple info (distance, countdown, together-since), caches it, and redraws the widgets.
 * Widgets auto-refresh at most every 30 minutes, so call this whenever new data arrives.
 */
export async function refreshWidget(known?: CoupleInfo | null): Promise<void> {
  try {
    let data: WidgetData;
    if (!(await getToken())) data = widgetDataFromCouple(null, null);
    else {
      try {
        const cached = await loadWidgetData();
        const [couple, myName] = await Promise.all([
          known ? Promise.resolve(known) : api.couple(),
          meName().catch(() => cached?.myName ?? null),
        ]);
        data = widgetDataFromCouple(couple, myName);
      } catch {
        data = (await loadWidgetData()) ?? widgetDataFromCouple(null, null);
      }
    }
    await saveWidgetData(data);
    // Same moment the countdown may have changed (app open, partner's push, sign-out): keep reminders in step.
    await syncCountdownReminders(data.paired ? data.countdownDate : null, data.countdownLabel).catch((e) =>
      console.warn('[reminders]', e),
    );
  } finally {
    await renderWidgetsFromCache([WIDGETS.distance, WIDGETS.countdown, WIDGETS.together]);
  }
}

/** Puts the partner's newest drawing on the drawing widget (downloads its thumbnail once). */
export async function refreshDrawingWidget(): Promise<string | null> {
  const token = await getToken();
  if (!token) {
    await saveWidgetDrawing(null, null);
  } else {
    const { drawing } = await api.latestDrawing();
    const cached = await loadWidgetDrawing();
    if (!drawing) await saveWidgetDrawing(null, null);
    else if (drawing.id !== cached?.id) {
      const res = await fetch(`${API_URL}/drawings/${drawing.id}/thumb`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(`thumb ${res.status}`);
      await saveWidgetDrawing(drawing, new Uint8Array(await res.arrayBuffer()));
    }
  }
  await renderWidgetsFromCache([WIDGETS.drawing]);
  return (await loadWidgetDrawing())?.id ?? null;
}

/** On sign-out / unpair: forget the name and drawing, then redraw. */
export async function resetWidgets(): Promise<void> {
  await saveWidgetData(null);
  await saveWidgetDrawing(null, null);
  await renderWidgetsFromCache();
}
