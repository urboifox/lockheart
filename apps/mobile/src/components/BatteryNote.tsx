import { useEffect, useState } from 'react';
import { AppState, Linking, Pressable, StyleSheet, Text } from 'react-native';
import Animated, { FadeInDown, FadeOut } from 'react-native-reanimated';
import { isBatteryUnrestricted } from '../../modules/lock-screen';
import { hideBackgroundNote, useBackgroundMissed } from '../lib/bg-health';
import { colors, radius, space } from '../lib/theme';
import { useDialog } from './Dialog';
import { Icon } from './Icon';

/**
 * Whether Android lets Lockheart run unrestricted in the background (null = can't tell).
 * Re-read whenever the app comes back to the front, e.g. after changing it in settings.
 */
export function useBatteryUnrestricted(): boolean | null {
  const [value, setValue] = useState(isBatteryUnrestricted);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && setValue(isBatteryUnrestricted()));
    return () => sub.remove();
  }, []);
  return value;
}

/**
 * A small pill on home, shown only after a real miss: a drawing's push was held back while the app
 * was closed (see lib/bg-health). Tapping it explains the fix in a sheet.
 */
export function BatteryNote() {
  const missed = useBackgroundMissed();
  const dialog = useDialog();

  if (!missed) return null;

  const explain = async () => {
    const choice = await dialog.choose(
      'Get drawings while the app is closed',
      [
        { label: 'Open settings', value: 'open', icon: 'settings-outline' },
        { label: 'Don’t show again', value: 'hide', icon: 'eye-off-outline' },
      ],
      'Your phone held back a drawing until you opened the app. It’s pausing Lockheart to save battery.\n\n1. Tap Open settings\n2. Open Battery (or Battery usage)\n3. Choose Unrestricted, or allow background activity and auto launch',
    );
    if (choice === 'open') void Linking.openSettings();
    if (choice === 'hide') void hideBackgroundNote();
  };

  return (
    <Animated.View entering={FadeInDown.duration(400)} exiting={FadeOut.duration(200)} style={s.wrap}>
      <Pressable onPress={() => void explain()} style={({ pressed }) => [s.pill, pressed && { opacity: 0.7 }]} hitSlop={6}>
        <Icon name="battery-charging-outline" size={15} color={colors.roseDark} />
        <Text style={s.text}>Allow background activity</Text>
        <Icon name="chevron-forward" size={13} color={colors.roseDark} />
      </Pressable>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  wrap: { alignItems: 'flex-start', marginBottom: space(3) },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.blush,
    borderRadius: radius.pill,
    paddingHorizontal: space(3),
    height: 30,
  },
  text: { fontSize: 13, fontWeight: '700', color: colors.roseDark },
});
