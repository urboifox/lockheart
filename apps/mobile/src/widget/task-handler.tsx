'use no memo';
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { loadWidgetCache, refreshDrawingWidget, refreshWidget, widgetFor } from '../lib/widget';
import { getToken } from '../lib/session';
import { WIDGETS } from './widgets';

/** Runs headless when Android asks a widget to (re)draw: added, periodic update, resized. */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  const { widgetAction, widgetInfo, renderWidget } = props;
  if (widgetAction === 'WIDGET_DELETED' || widgetAction === 'WIDGET_CLICK') return;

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
