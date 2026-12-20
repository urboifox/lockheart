import { JAR_SHAKE_MS, JAR_SIZE, type Jar, type JarMemory } from '@lockheart/shared';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, Vibration, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChatLiquid } from '../components/ChatLiquid';
import { Icon } from '../components/Icon';
import { JarHearts } from '../components/JarHearts';
import { Button, Muted } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { refreshMoments } from '../lib/moments';
import { useLive } from '../lib/live';
import { colors, space } from '../lib/theme';
import { toast } from '../lib/toast';
import { useCouple } from '../lib/use-couple';
import { useJar } from '../lib/use-jar';

/** Every message, drawing and heart tap of you two is a heart in here. Full, you open it together and an old memory comes out. */
export default function LoveJar() {
  const insets = useSafeAreaInsets();
  const [jar, setJar] = useState<Jar | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const { couple } = useCouple();
  const name = couple?.partner ? (couple.partner.displayName ?? couple.partner.username) : 'your love';
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  /** The jar after the one that just popped. It waits until you're back, so you don't see it behind the memory. */
  const next = useRef<Jar | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      // Back from the memory: now the next jar can take its place.
      setOpen(false);
      if (next.current) setJar(next.current);
      next.current = null;
      api
        .jar()
        .then((j) => {
          setJar(j);
          setError(null);
        })
        .catch((err) => setError(errorMessage(err)));
      return () => setFocused(false);
    }, []),
  );

  const show = (memory: JarMemory | null) => {
    if (memory?.kind === 'moment') router.push({ pathname: '/moment/[id]', params: { id: memory.id } });
    else if (memory) router.push({ pathname: '/drawing/[id]', params: { id: memory.id } });
  };

  // More hearts while you're looking. Not while it's open: the next jar waits its turn.
  const { jar: latest } = useLive();
  const [seen, setSeen] = useState(latest);
  if (latest && latest !== seen && !open) {
    setSeen(latest);
    if (jar) setJar(latest);
  }

  const full = !!jar && jar.hearts >= JAR_SIZE;
  const together = useJar(full, ({ memory, hearts, opened }) => {
    setOpen(true);
    const ready = memory?.kind === 'moment' ? refreshMoments().catch(() => {}) : null;
    timer.current = setTimeout(async () => {
      await ready;
      if (memory) {
        next.current = { hearts, opened };
        return show(memory);
      }
      setOpen(false);
      setJar({ hearts, opened });
    }, 1700);
  });
  const { partner, ready } = together;

  const shaking = partner.shaking && ready;
  const phase = open ? 'open' : shaking ? 'shaking' : ready ? 'waiting' : 'still';
  useEffect(() => {
    if (phase === 'still') return;
    if (phase === 'open') Vibration.vibrate([0, 70, 60, 220]);
    else if (phase === 'waiting') Vibration.vibrate([0, 14, 70, 14, 620], true);
    else Vibration.vibrate(RUMBLE);
    return () => Vibration.cancel();
  }, [phase]);

  const ask = async () => {
    setAsking(true);
    try {
      await api.callForJar();
      toast(`${name} got a notification`);
    } catch (err) {
      toast(errorMessage(err), true);
    } finally {
      setAsking(false);
    }
  };

  if (!jar) {
    return <View style={s.center}>{error ? <Muted>{error}</Muted> : <ActivityIndicator color={colors.rose} size="large" />}</View>;
  }
  const waiting = together.state === 'elsewhere' ? 'It’s open on another phone of yours' : null;
  return (
    <View style={[s.screen, { paddingTop: insets.top + HEADER, paddingBottom: insets.bottom + space(6) }]}>
      {full || open ? <ChatLiquid here both={partner.here || open} splash={open ? 1 : 0} /> : null}
      <View style={s.stage}>
        {/* Not running behind another screen; new hearts or an emptied jar start it fresh. */}
        {focused || open ? (
          <JarHearts
            key={`${jar.opened}-${jar.hearts}`}
            count={jar.hearts}
            open={open}
            shake={shaking ? 'harder' : ready || partner.ready ? 'little' : 'no'}
          />
        ) : null}
      </View>
      <Animated.View entering={FadeIn.duration(300)} style={s.texts}>
        <Text style={s.count}>
          {open ? 'Here it comes' : shaking ? 'Hold on tight' : full ? 'It’s full!' : `${jar.hearts} of ${JAR_SIZE} hearts`}
        </Text>
        {/* Balanced: never one word alone on the second line. */}
        <Text style={s.sub} textBreakStrategy="balanced">
          {open
            ? 'An old memory of you two.'
            : !full
              ? 'Every message, drawing and heart tap drops one in.'
              : (waiting ??
                (shaking
                  ? 'Don’t let go'
                  : partner.ready
                    ? `${name} is holding it, hold it too`
                    : partner.here
                      ? ready
                        ? `${name} is here, they have to hold it too`
                        : `${name} is here. Hold it at the same time`
                      : `There’s an old memory of you two inside. You open it together, so ${name} has to be here too.`))}
        </Text>
        {jar.opened ? (
          <View style={s.opened}>
            <Icon name="heart" size={14} color={colors.rose} />
            <Text style={s.openedText}>{jar.opened === 1 ? '1 jar opened together' : `${jar.opened} jars opened together`}</Text>
          </View>
        ) : null}
      </Animated.View>
      {full ? (
        <View style={s.buttons}>
          {/* Always takes its place, so the button under it never moves. */}
          <Fade on={together.state === 'open' && !partner.here && !open}>
            <Button
              title={`Ask ${name} to come`}
              icon="notifications"
              variant="secondary"
              onPress={() => void ask()}
              loading={asking}
              style={s.ask}
            />
          </Fade>
          <Fade on={!open}>
            <Wiggle on={ready && !open} hard={shaking}>
              <Button
                title={shaking || open ? 'Keep holding' : ready ? `Waiting for ${name}` : 'Hold to open'}
                icon="heart"
                onHold={together.hold}
                behind={<Filling on={shaking || open} />}
                // Not while you hold it: a disabled button wouldn't notice you letting go.
                disabled={open || (together.state !== 'open' && !ready)}
                big
              />
            </Wiggle>
          </Fade>
        </View>
      ) : null}
    </View>
  );
}

/** While you both hold it: buzzes that get longer and closer together until it pops. */
const RUMBLE = (() => {
  const pattern = [0];
  for (let t = 0; t < JAR_SHAKE_MS;) {
    const k = t / JAR_SHAKE_MS;
    const on = Math.round(14 + 60 * k * k);
    const off = Math.round(170 - 140 * k);
    pattern.push(on, off);
    t += on + off;
  }
  return pattern;
})();

function Fade({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <Animated.View style={[s.fade, { opacity: on ? 1 : 0 }]} pointerEvents={on ? 'auto' : 'none'}>
      {children}
    </Animated.View>
  );
}

/** Fills the button while you both hold it, slowly at first, and is full the moment it pops. Let go and it runs back. */
function Filling({ on }: { on: boolean }) {
  const full = useSharedValue(0);
  useEffect(() => {
    full.set(
      on
        ? withTiming(1, { duration: JAR_SHAKE_MS, easing: Easing.in(Easing.quad) })
        : withTiming(0, { duration: 450, easing: Easing.inOut(Easing.quad) }),
    );
  }, [on, full]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: `${(full.get() - 1) * 100}%` }] }));
  return <Animated.View style={[s.filling, style]} />;
}

/** Wiggles now and then while it waits, and without a break once it's about to pop. */
function Wiggle({ on, hard, children }: { on: boolean; hard: boolean; children: ReactNode }) {
  const turn = useSharedValue(0);
  useEffect(() => {
    if (!on) {
      turn.set(withTiming(0, { duration: 150 }));
      return;
    }
    const to = (deg: number) => withTiming(deg, { duration: hard ? 45 : 80 });
    const most = hard ? 2.2 : 1.6;
    turn.set(withRepeat(withSequence(to(most), to(-most), to(most * 0.7), to(-most * 0.7), to(0), withDelay(hard ? 0 : 650, to(0))), -1));
    return () => cancelAnimation(turn);
  }, [on, hard, turn]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }, { scale: 1 + Math.abs(turn.get()) * 0.008 }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

/** The header lies over the screen, so the hearts can fly past it. */
const HEADER = 56;

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(8), backgroundColor: colors.cream },
  screen: { flex: 1, backgroundColor: colors.cream, paddingHorizontal: space(6), gap: space(6) },
  buttons: { gap: space(3) },
  ask: { backgroundColor: colors.white },
  filling: { ...StyleSheet.absoluteFill, borderRadius: 999, backgroundColor: colors.roseDark },
  fade: { transitionProperty: 'opacity', transitionDuration: 450, transitionTimingFunction: 'ease-in-out' },
  // Two lines, also when it's one: the jar stays where it is.
  sub: { color: colors.muted, fontSize: 13, lineHeight: 19, minHeight: 38, textAlign: 'center' },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  texts: { alignItems: 'center', gap: space(1) },
  opened: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(1.5),
    marginTop: space(3),
    paddingHorizontal: space(3.5),
    paddingVertical: space(1.5),
    borderRadius: 999,
    backgroundColor: colors.white,
  },
  openedText: { fontSize: 13, fontWeight: '700', color: colors.ink },
  count: { fontSize: 24, fontWeight: '800', color: colors.ink },
});
