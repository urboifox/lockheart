import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { BackHandler, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tallText } from '../lib/tall-text';
import { colors, radius, space } from '../lib/theme';
import { CalendarSheet } from './CalendarSheet';
import { Icon, type IconName } from './Icon';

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
  /** Set for a sheet with its own content. */
  Content?: ComponentType<{ done: (v: unknown) => void }>;
};

type DialogApi = {
  /** Bottom sheet with a list of choices. Resolves to the chosen value, or null if dismissed. */
  choose<T>(title: string, actions: Action<T>[], message?: string): Promise<T | null>;
  /** Yes / no question. Resolves true if confirmed. */
  confirm(opts: { title: string; message?: string; confirmLabel: string; destructive?: boolean }): Promise<boolean>;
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

/** In-app sheets instead of native alert popups. Rendered above everything else. */
export function DialogProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<Request | null>(null);
  // The open request, kept in a ref so the API object (created once) can resolve it.
  const reqRef = useRef<Request | null>(null);
  const open = useCallback((r: Request) => {
    reqRef.current?.resolve(null);
    reqRef.current = r;
    // An open keyboard would cover the sheet.
    Keyboard.dismiss();
    setReq(r);
  }, []);
  const insets = useSafeAreaInsets();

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
    choose: (title, actions, message) =>
      new Promise((resolve) => {
        open({
          title,
          message,
          actions: actions as Action<unknown>[],
          resolve: resolve as (v: unknown) => void,
        });
      }),
    confirm: ({ title, message, confirmLabel, destructive }) =>
      new Promise<boolean>((resolve) => {
        open({
          title,
          message,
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
          <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(150)} style={[StyleSheet.absoluteFill, s.backdrop]}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => close(null)} accessibilityLabel="Close" />
          </Animated.View>
          <Animated.View
            entering={SlideInDown.duration(240).easing(Easing.out(Easing.cubic))}
            exiting={SlideOutDown.duration(160)}
            style={[s.sheet, { paddingBottom: insets.bottom + space(4) }]}
          >
            <View style={s.handle} />
            {req.Content ? (
              <req.Content done={close} />
            ) : req.date ? (
              <CalendarSheet title={req.title} value={req.date.value} maxToday={req.date.maxToday} minToday={req.date.minToday} onDone={close} />
            ) : (
              <>
                <Text style={s.title}>{req.title}</Text>
                {req.message ? <Text style={[s.message, tallText(req.message, 15)]}>{req.message}</Text> : null}
                <View style={{ marginTop: space(3), gap: space(2) }}>
                  {req.actions.map((a, i) => (
                    <Pressable
                      key={i}
                      onPress={() => close(a.value)}
                      style={({ pressed }) => [s.action, a.destructive && s.actionDanger, pressed && { opacity: 0.7 }]}
                    >
                      {a.icon ? <Icon name={a.icon} size={22} color={a.destructive ? colors.danger : colors.roseDark} /> : null}
                      <Text style={[s.actionText, a.destructive && { color: colors.danger }]}>{a.label}</Text>
                    </Pressable>
                  ))}
                  <Pressable onPress={() => close(null)} style={({ pressed }) => [s.cancel, pressed && { opacity: 0.6 }]}>
                    <Text style={s.cancelText}>Cancel</Text>
                  </Pressable>
                </View>
              </>
            )}
          </Animated.View>
        </View>
      )}
    </Ctx.Provider>
  );
}

const s = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(58,31,42,0.35)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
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
  cancel: { alignItems: 'center', justifyContent: 'center', minHeight: 50 },
  cancelText: { fontSize: 16, fontWeight: '600', color: colors.muted },
});
