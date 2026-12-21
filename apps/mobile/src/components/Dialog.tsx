import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { BackHandler, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  Keyframe,
  SlideInDown,
  SlideOutDown,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { tallText } from '../lib/tall-text';
import { colors, radius, shadow, space } from '../lib/theme';
import { CalendarSheet } from './CalendarSheet';
import { Icon, type IconName } from './Icon';
import { Press } from './Press';

type Action<T> = {
  label: string;
  value: T;
  icon?: IconName;
  destructive?: boolean;
};
type Request = {
  title: string;
  message?: string;
  actions: Action<unknown>[];
  resolve: (v: unknown) => void;
  /** Set for a date sheet instead of a list of actions. */
  date?: { value: string | null; maxToday?: boolean; minToday?: boolean };
  /** A small card over the screen instead of a sheet. The keyboard stays open. */
  popup?: boolean;
  /** Set for a sheet with its own content. */
  Content?: ComponentType<{ done: (v: unknown) => void }>;
};

type DialogApi = {
  /** Bottom sheet (or a popup) with a list of choices. Resolves to the chosen value, or null if dismissed. */
  choose<T>(title: string, actions: Action<T>[], message?: string, popup?: boolean): Promise<T | null>;
  /** Yes / no question. Resolves true if confirmed. */
  confirm(opts: { title: string; message?: string; confirmLabel: string; destructive?: boolean; popup?: boolean }): Promise<boolean>;
  /** Calendar sheet. Resolves to the chosen day as YYYY-MM-DD, or null if cancelled. */
  pickDate(opts: { title: string; value: string | null; maxToday?: boolean; minToday?: boolean }): Promise<string | null>;
  /** Sheet with its own content. Resolves to what the content passes to `done`, or null if dismissed. */
  sheet<T>(Content: ComponentType<{ done: (v: T | null) => void }>): Promise<T | null>;
};

const Ctx = createContext<DialogApi | null>(null);

export function useDialog(): DialogApi {
  const api = useContext(Ctx);
  if (!api) throw new Error('useDialog outside DialogProvider');
  return api;
}

/** In-app sheets and popups instead of native alert popups. Rendered above everything else. */
export function DialogProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<Request | null>(null);
  // The open request, kept in a ref so the API object (created once) can resolve it.
  const reqRef = useRef<Request | null>(null);
  // How far the open sheet is pulled down, 0 to 1. The dark behind it fades along.
  const pulled = useSharedValue(0);
  const dim = useAnimatedStyle(() => ({ opacity: 1 - 0.8 * pulled.get() }));
  const open = useCallback((r: Request) => {
    reqRef.current?.resolve(null);
    reqRef.current = r;
    // An open keyboard would cover a sheet. A popup moves above it.
    if (!r.popup) Keyboard.dismiss();
    pulled.set(0);
    setReq(r);
  }, [pulled]);
  const close = useCallback((value: unknown) => {
    reqRef.current?.resolve(value);
    reqRef.current = null;
    setReq(null);
  }, []);

  useEffect(() => {
    if (!req) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close(null);
      return true;
    });
    return () => sub.remove();
  }, [req, close]);

  const [api] = useState<DialogApi>(() => ({
    choose: (title, actions, message, popup) =>
      new Promise((resolve) => {
        open({
          title,
          message,
          popup,
          actions: actions as Action<unknown>[],
          resolve: resolve as (v: unknown) => void,
        });
      }),
    confirm: ({ title, message, confirmLabel, destructive, popup }) =>
      new Promise<boolean>((resolve) => {
        open({
          title,
          message,
          popup,
          actions: [{ label: confirmLabel, value: true, destructive }],
          resolve: (v) => resolve(v === true),
        });
      }),
    sheet: (Content) =>
      new Promise((resolve) => {
        open({ title: '', actions: [], Content: Content as Request['Content'], resolve: resolve as (v: unknown) => void });
      }),
    pickDate: ({ title, value, maxToday, minToday }) =>
      new Promise<string | null>((resolve) => {
        open({
          title,
          actions: [],
          date: { value, maxToday, minToday },
          resolve: (v) => resolve(typeof v === 'string' ? v : null),
        });
      }),
  }));

  return (
    <Ctx.Provider value={api}>
      {children}
      {req && (
        <View style={StyleSheet.absoluteFill}>
          <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(150)} style={StyleSheet.absoluteFill}>
            <Animated.View style={[StyleSheet.absoluteFill, s.backdrop, dim]} />
            <Pressable style={StyleSheet.absoluteFill} onPress={() => close(null)} accessibilityLabel="Close" />
          </Animated.View>
          {req.popup ? (
            <Popup title={req.title} message={req.message} actions={req.actions} onDone={close} />
          ) : (
            <Sheet pulled={pulled} onClose={close}>
              {req.Content ? (
                <req.Content done={close} />
              ) : req.date ? (
                <CalendarSheet
                  title={req.title}
                  value={req.date.value}
                  maxToday={req.date.maxToday}
                  minToday={req.date.minToday}
                  onDone={close}
                />
              ) : (
                <>
                  <Text style={s.title}>{req.title}</Text>
                  {req.message ? <Text style={[s.message, tallText(req.message, 15)]}>{req.message}</Text> : null}
                  <View style={{ marginTop: space(3), gap: space(2) }}>
                    {req.actions.map((a, i) => (
                      <Press
                        key={i}
                        onPress={() => close(a.value)}
                        ripple={a.destructive ? 'red' : 'pink'}
                        style={[s.action, a.destructive && s.actionDanger]}
                      >
                        {a.icon ? <Icon name={a.icon} size={22} color={a.destructive ? colors.danger : colors.roseDark} /> : null}
                        <Text style={[s.actionText, a.destructive && { color: colors.danger }]}>{a.label}</Text>
                      </Press>
                    ))}
                    <Press onPress={() => close(null)} style={s.cancel}>
                      <Text style={s.cancelText}>Cancel</Text>
                    </Press>
                  </View>
                </>
              )}
            </Sheet>
          )}
        </View>
      )}
    </Ctx.Provider>
  );
}

/** Slides up from the bottom. Pull it down, by the handle or anywhere on it, to close it. */
function Sheet({ pulled, onClose, children }: { pulled: SharedValue<number>; onClose: (v: unknown) => void; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const y = useSharedValue(0);
  const height = useSharedValue(1);
  const dismiss = () => onClose(null);
  const pan = usePanGesture({
    maxPointers: 1,
    // Later than a list or a wheel inside it, so those still scroll.
    activeOffsetY: 14,
    failOffsetX: [-24, 24],
    onUpdate: (e) => {
      'worklet';
      // Counted from where the pull began to count, so it doesn't jump.
      y.set(Math.max(0, e.translationY));
      pulled.set(Math.min(1, y.get() / height.get()));
    },
    onDeactivate: (e) => {
      'worklet';
      // Far enough, the same on a tall sheet, or a quick flick. It leaves from where the finger let go.
      if (y.get() > 72 || (e.velocityY > 700 && y.get() > 12)) scheduleOnRN(dismiss);
      else {
        y.set(withTiming(0, { duration: 200, easing: Easing.out(Easing.cubic) }));
        pulled.set(withTiming(0, { duration: 200 }));
      }
    },
  });
  const drag = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  return (
    <Animated.View
      entering={SlideInDown.duration(240).easing(Easing.out(Easing.cubic))}
      exiting={SlideOutDown.duration(160)}
      style={s.sheetSpace}
      onLayout={(e) => height.set(e.nativeEvent.layout.height)}
    >
      <GestureDetector gesture={pan}>
        <Animated.View style={[s.sheet, { paddingBottom: insets.bottom + space(4) }, drag]} collapsable={false}>
          <View style={s.handle} />
          {children}
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

/** In the middle of what the keyboard leaves free. One action sits next to Cancel, more become tiles. */
function Popup({ title, message, actions, onDone }: Pick<Request, 'title' | 'message' | 'actions'> & { onDone: (v: unknown) => void }) {
  const insets = useSafeAreaInsets();
  const [keyboard, setKeyboard] = useState(() => (Keyboard.isVisible() ? (Keyboard.metrics()?.height ?? 0) : 0));
  useEffect(() => {
    const subs = [
      Keyboard.addListener('keyboardDidShow', (e) => setKeyboard(e.endCoordinates.height)),
      Keyboard.addListener('keyboardDidHide', () => setKeyboard(0)),
    ];
    return () => subs.forEach((sub) => sub.remove());
  }, []);
  const single = actions.length === 1 ? actions[0]! : null;
  return (
    <View style={[s.popupSpace, { paddingTop: insets.top, paddingBottom: Math.max(keyboard, insets.bottom) }]} pointerEvents="box-none">
      <Animated.View entering={popupIn} exiting={popupOut} style={s.popup}>
        <Text style={[s.title, s.popupText]}>{title}</Text>
        {message ? <Text style={[s.message, s.popupText, tallText(message, 15)]}>{message}</Text> : null}
        {single ? null : (
          <View style={s.tiles}>
            {actions.map((a, i) => (
              <Press
                key={i}
                onPress={() => onDone(a.value)}
                accessibilityRole="button"
                ripple={a.destructive ? 'red' : 'pink'}
                style={[s.tile, a.destructive && s.actionDanger]}
              >
                {a.icon ? <Icon name={a.icon} size={28} color={a.destructive ? colors.danger : colors.rose} /> : null}
                <Text style={[s.tileText, a.destructive && { color: colors.danger }]}>{a.label}</Text>
              </Press>
            ))}
          </View>
        )}
        <View style={s.popupRow}>
          <Press
            onPress={() => onDone(null)}
            accessibilityRole="button"

            style={[s.popupButton, single && { backgroundColor: colors.blush }]}
          >
            <Text style={[s.cancelText, single && { color: colors.roseDark }]}>Cancel</Text>
          </Press>
          {single ? (
            <Press
              onPress={() => onDone(single.value)}
              accessibilityRole="button"
              ripple="white"
              style={[s.popupButton, { backgroundColor: colors.rose }]}
            >
              <Text style={[s.cancelText, { color: colors.white, fontWeight: '800' }]}>{single.label}</Text>
            </Press>
          ) : null}
        </View>
      </Animated.View>
    </View>
  );
}

const ease = Easing.out(Easing.cubic);
const popupIn = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.92 }, { translateY: 10 }] },
  100: { opacity: 1, transform: [{ scale: 1 }, { translateY: 0 }], easing: ease },
}).duration(200);
const popupOut = new Keyframe({
  0: { opacity: 1, transform: [{ scale: 1 }] },
  100: { opacity: 0, transform: [{ scale: 0.95 }], easing: ease },
}).duration(130);

const s = StyleSheet.create({
  popupSpace: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space(8) },
  popup: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 28,
    backgroundColor: colors.cream,
    paddingHorizontal: space(4),
    paddingTop: space(5),
    paddingBottom: space(4),
    ...shadow.float,
  },
  popupText: { textAlign: 'center' },
  popupRow: { flexDirection: 'row', gap: space(2.5), marginTop: space(4) },
  popupButton: { overflow: 'hidden', flex: 1, minHeight: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', gap: space(2.5), marginTop: space(4), marginBottom: -space(2) },
  tile: {
    overflow: 'hidden',
    flex: 1,
    minHeight: 92,
    gap: space(2),
    paddingHorizontal: space(2),
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
  },
  tileText: { fontSize: 15, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  backdrop: { backgroundColor: 'rgba(58,31,42,0.35)' },
  sheetSpace: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  sheet: {
    backgroundColor: colors.cream,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: space(5),
    paddingTop: space(3),
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.line,
    marginBottom: space(4),
  },
  title: { fontSize: 20, fontWeight: '800', color: colors.ink },
  message: {
    fontSize: 15,
    color: colors.muted,
    marginTop: space(1.5),
    lineHeight: 21,
  },
  action: {
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(3),
    backgroundColor: colors.white,
    borderRadius: radius.md,
    paddingHorizontal: space(4),
    minHeight: 56,
  },
  actionDanger: { backgroundColor: colors.dangerSoft },
  actionText: { fontSize: 17, fontWeight: '700', color: colors.ink },
  cancel: { borderRadius: radius.pill, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', minHeight: 50 },
  cancelText: { fontSize: 16, fontWeight: '600', color: colors.muted },
});
