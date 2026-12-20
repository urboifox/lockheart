import type { Tabs } from 'expo-router/js-tabs';
import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react';
import { Keyboard, Pressable, StyleSheet, Text } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSequence, withTiming, ZoomIn, ZoomOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLive } from '../lib/live';
import { colors, radius, shadow, space, TAB_BAR_HEIGHT } from '../lib/theme';
import { Icon, type IconName } from './Icon';

type Props = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

const TABS: Record<string, { label: string; icon: IconName; active: IconName }> = {
  index: { label: 'Home', icon: 'heart-outline', active: 'heart' },
  board: { label: 'Board', icon: 'images-outline', active: 'images' },
  chat: { label: 'Chat', icon: 'chatbubble-outline', active: 'chatbubble' },
};
const PAD = 6;
/** Coming and going is a soft fade with hardly any movement. Going is quicker: the next page is already there. */
const GO = { duration: 130, easing: Easing.out(Easing.quad) };
const COME = { duration: 220, easing: Easing.out(Easing.quad) };
const ease = { duration: 260, easing: Easing.out(Easing.cubic) };

/**
 * Floating pill with three tabs; a soft bubble glides to the one you're on. Hides while typing, and in the chat: that's
 * a room of its own, with a way back in its header.
 */
export function TabBar({ state, emitter, navigateToTab }: Props) {
  const insets = useSafeAreaInsets();
  const { unread } = useLive();
  const [width, setWidth] = useState(0);
  const item = (width - PAD * 2) / state.routes.length;
  const at = useSharedValue(state.index);
  const hidden = useSharedValue(0);
  const inChat = state.routes[state.index]?.name === 'chat';
  const left = useSharedValue(inChat ? 1 : 0);

  /** Where the bar is already going: a tap starts it, and the page that follows shouldn't start it over. */
  const aim = useRef(state.index);
  const goTo = useCallback(
    (index: number, chat: boolean) => {
      if (aim.current === index) return;
      aim.current = index;
      at.set(withTiming(index, ease));
      left.set(withTiming(chat ? 1 : 0, chat ? GO : COME));
    },
    [at, left],
  );
  useEffect(() => goTo(state.index, inChat), [goTo, state.index, inChat]);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => hidden.set(withTiming(1, GO)));
    const hide = Keyboard.addListener('keyboardDidHide', () => hidden.set(withTiming(0, COME)));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [hidden]);

  const barStyle = useAnimatedStyle(() => ({
    opacity: 1 - Math.max(hidden.get(), left.get()),
    transform: [{ translateY: Math.max(hidden.get(), left.get()) * 10 }],
  }));
  const bubbleStyle = useAnimatedStyle(() => ({ transform: [{ translateX: at.get() * item }] }));

  return (
    <>
      <Animated.View
        style={[s.bar, { bottom: insets.bottom + 10 }, barStyle]}
        pointerEvents={inChat ? 'none' : 'auto'}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessibilityRole="tablist"
      >
        {width ? <Animated.View style={[s.bubble, { width: item }, bubbleStyle]} /> : null}
        {state.routes.map((route, i) => {
          const tab = TABS[route.name];
          if (!tab) return null;
          const focused = state.index === i;
          return (
            <TabItem
              key={route.key}
              label={tab.label}
              icon={focused ? tab.active : tab.icon}
              focused={focused}
              badge={route.name === 'chat' ? unread : 0}
              onPress={() => {
                const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (focused || e.defaultPrevented) return;
                // Moving first, on the UI thread, then the page: building it keeps the app busy for a moment.
                goTo(i, route.name === 'chat');
                requestAnimationFrame(() => navigateToTab(route.key));
              }}
            />
          );
        })}
      </Animated.View>
    </>
  );
}

type ItemProps = { label: string; icon: IconName; focused: boolean; badge: number; onPress: () => void };

function TabItem({ label, icon, focused, badge, onPress }: ItemProps) {
  const pop = useSharedValue(1);
  useEffect(() => {
    if (focused) pop.set(withSequence(withTiming(1.16, { duration: 120 }), withTiming(1, ease)));
  }, [focused, pop]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: pop.get() }] }));
  return (
    <Pressable
      onPress={onPress}

      style={s.item}
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={badge ? `${label}, ${badge} new` : label}
    >
      <Animated.View style={style}>
        <Icon name={icon} size={22} color={focused ? colors.rose : colors.muted} />
        {badge ? (
          <Animated.View entering={ZoomIn.duration(180)} exiting={ZoomOut.duration(140)} style={s.badge}>
            <Text style={s.badgeText}>{badge > 9 ? '9+' : badge}</Text>
          </Animated.View>
        ) : null}
      </Animated.View>
      <Text style={[s.label, focused && s.labelActive]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  bar: {
    position: 'absolute',
    alignSelf: 'center',
    width: '74%',
    maxWidth: 340,
    height: TAB_BAR_HEIGHT,
    padding: PAD,
    flexDirection: 'row',
    borderRadius: radius.pill,
    backgroundColor: colors.white,
    ...shadow.float,
  },
  bubble: { position: 'absolute', left: PAD, top: PAD, bottom: PAD, borderRadius: radius.pill, backgroundColor: colors.blush },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 },
  label: { fontSize: 11, fontWeight: '700', color: colors.muted },
  labelActive: { color: colors.roseDark },
  badge: {
    position: 'absolute',
    top: -5,
    right: -11,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: space(1),
    backgroundColor: colors.rose,
    borderWidth: 2,
    borderColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: 9, lineHeight: 12, fontWeight: '800', color: colors.white },
});
