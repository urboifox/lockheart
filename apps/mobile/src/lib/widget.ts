import { createElement } from 'react';
import { requestWidgetUpdate } from 'react-native-android-widget';
import { TogetherWidget, WIDGET_NAME } from '../widget/TogetherWidget';
import { api } from './api';
import { getToken } from './session';
import { loadWidgetData, saveWidgetData, widgetDataFromCouple, type WidgetData } from './widget-data';

/** Re-renders every placed widget from cached data (no network). */
export async function renderWidgetsFromCache(): Promise<void> {
  const data = await loadWidgetData();
  await requestWidgetUpdate({
    widgetName: WIDGET_NAME,
    renderWidget: () => createElement(TogetherWidget, { data }),
  }).catch(() => {});
}

/**
 * Fetches fresh couple info (distance + countdown), caches it, and redraws the widget.
 * Widgets auto-refresh at most every 30 minutes, so call this whenever new data arrives.
 */
export async function refreshWidget(known?: WidgetData | null): Promise<void> {
  try {
    let data = known ?? null;
    if (!data) {
      if (!(await getToken())) data = widgetDataFromCouple(null);
      else {
        try {
          data = widgetDataFromCouple(await api.couple());
        } catch {
          data = (await loadWidgetData()) ?? widgetDataFromCouple(null);
        }
      }
    }
    await saveWidgetData(data);
  } finally {
    await renderWidgetsFromCache();
  }
}
