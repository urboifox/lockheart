'use no memo';
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { api } from '../lib/api';
import { getToken } from '../lib/session';
import { loadWidgetData, saveWidgetData, widgetDataFromCouple } from '../lib/widget-data';
import { TogetherWidget } from './TogetherWidget';

/** Runs headless when Android asks the widget to (re)draw: added, periodic update, resized. */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  const { widgetAction, renderWidget } = props;
  if (widgetAction === 'WIDGET_DELETED' || widgetAction === 'WIDGET_CLICK') return;

  // Draw immediately from cache, then try to refresh from the server.
  const cached = await loadWidgetData();
  renderWidget(<TogetherWidget data={cached} />);

  if (widgetAction === 'WIDGET_UPDATE' || widgetAction === 'WIDGET_ADDED') {
    try {
      if (!(await getToken())) return;
      const fresh = widgetDataFromCouple(await api.couple());
      await saveWidgetData(fresh);
      renderWidget(<TogetherWidget data={fresh} />);
    } catch {
      // Offline or signed out: the cached render stays.
    }
  }
}
