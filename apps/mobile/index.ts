// App entry. Background work must be registered at module scope before the app renders,
// so the push task and the widget handler are imported here, then Expo Router boots.
import './src/background/tasks';
import { registerWidgetTaskHandler } from 'react-native-android-widget';
import { widgetTaskHandler } from './src/widget/task-handler';

registerWidgetTaskHandler(widgetTaskHandler);

import 'expo-router/entry';
