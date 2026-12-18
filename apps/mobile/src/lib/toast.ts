import { ToastAndroid } from 'react-native';

/** The short system hint at the bottom of the screen ("Saved", "Sent", ...). */
export function toast(message: string, long = false) {
  ToastAndroid.show(message, long ? ToastAndroid.LONG : ToastAndroid.SHORT);
}
