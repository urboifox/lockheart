'use no memo';
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { loadWidgetCache, refreshDrawingWidget, refreshWidget, widgetFor } from '../lib/widget';
import { getToken } from '../lib/session';
import { HEART_COOLDOWN_MS, sendHeartFromWidget } from './heart';
import { SEND_HEART, WIDGETS } from './widgets';

/** Runs headless when Android asks a widget to (re)draw: added, periodic update, resized. */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  const { widgetAction, widgetInfo, renderWidget } = props;
  if (widgetAction === 'WIDGET_DELETED') return;

  if (widgetAction === 'WIDGET_CLICK') {
    if (props.clickAction !== SEND_HEART) return;
    const cache = await loadWidgetCache();
    const result = await sendHeartFromWidget();
    if (result === 'cooldown') return;
    renderWidget(widgetFor(widgetInfo.widgetName, widgetInfo, cache, result === 'sent' ? 'sent' : 'error'));
    // Back to the plain heart after a moment. If Android ends this task early, the next periodic
    // update redraws it plain anyway.
    await new Promise((r) => setTimeout(r, HEART_COOLDOWN_MS));
    renderWidget(widgetFor(widgetInfo.widgetName, widgetInfo, cache));
    return;
  }

  // Draw immediately from cache, then try to refresh from the server.
  renderWidget(widgetFor(widgetInfo.widgetName, widgetInfo, await loadWidgetCache()));

  if (widgetAction === 'WIDGET_UPDATE' || widgetAction === 'WIDGET_ADDED') {
    try {
      if (!(await getToken())) return;
      if (widgetInfo.widgetName === WIDGETS.drawing) await refreshDrawingWidget();
      else await refreshWidget();
      renderWidget(widgetFor(widgetInfo.widgetName, widgetInfo, await loadWidgetCache()));
    } catch {
      // Offline or signed out: the cached render stays.
    }
  }
}
