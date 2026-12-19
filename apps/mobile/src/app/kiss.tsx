import { KISS_APART, KISS_ASPECT, type Finger } from '@lockheart/shared';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Vibration, View, type GestureResponderEvent } from 'react-native';
import Animated, { FadeIn, FadeOut, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChatLiquid } from '../components/ChatLiquid';
import { GlitterPrint, Sparkles, useSparkles } from '../components/GlitterPrint';
import { HeartBurst } from '../components/HeartBurst';
import { LiveLines, useLines } from '../components/LiveLines';
import { Button, IconButton } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { colors, space } from '../lib/theme';
import { toast } from '../lib/toast';
import { useCouple } from '../lib/use-couple';
import { useTouch } from '../lib/use-touch';

/**
 * You both hold a finger on the screen and see each other's. When they meet, it's a kiss.
 * In hide and seek you don't see each other until you touch.
 * Either of you can also draw: glowing lines, live on both phones, that fade after a few seconds.
 */
export default function Touch() {
  const insets = useSafeAreaInsets();
  const { couple } = useCouple();
  const name = couple?.partner ? (couple.partner.displayName ?? couple.partner.username) : 'your love';
  const [size, setSize] = useState({ width: 1, height: 1 });
  const [mine, setMine] = useState<Finger | null>(null);
  const [theirs, setTheirs] = useState<Finger | null>(null);
  const [burst, setBurst] = useState<{ key: number; x: number; y: number } | null>(null);
  const [asking, setAsking] = useState(false);
  const me = usePrint();
  const them = usePrint();
  const sparkles = useSparkles(me, them);
  const [draw, setDraw] = useState(false);
  /** Something drawn since you picked up the brush: the hint can go. */
  const [drew, setDrew] = useState(false);
  // Refs too: the first point can come in before the next render.
  const theyDraw = useRef(false);
  const [theyDrawNow, setTheyDrawNow] = useState(false);

  // Hide and seek: you don't see or feel your partner's finger until you touch it. It stays found until one of you lifts.
  const [hide, setHide] = useState(false);
  const [found, setFound] = useState(false);
  const hidden = hide && !found;

  /** From the kiss until your fingers come apart (the server goes by the same distance). */
  const [kissed, setKissed] = useState(false);
  const touching = kissed && !!mine && !!theirs && Math.hypot(mine.x - theirs.x, (mine.y - theirs.y) * KISS_ASPECT) <= KISS_APART;
  if (kissed && !touching) setKissed(false);
  // As long as they touch, a soft hum, right after the big buzz of the kiss.
  useEffect(() => {
    if (!touching) return;
    const timer = setTimeout(() => Vibration.vibrate(HUM, true), KISS_BUZZ.reduce((a, b) => a + b) + 120);
    return () => {
      clearTimeout(timer);
      Vibration.cancel();
    };
  }, [touching]);

  const kissedAt = useRef(0);
  /** A short buzz, but never over the one of a kiss. */
  const feel = (ms: number) => {
    if (Date.now() - kissedAt.current > 900) Vibration.vibrate(ms);
  };

  const {
    state,
    partnerHere,
    move,
    setDraw: tellDraw,
    setHide: tellHide,
    sendInk,
  } = useTouch({
    // Your partner's finger starts or stops drawing; yours stays what it is.
    mode: (next) => {
      theyDraw.current = next;
      setTheyDrawNow(next);
      setTheirs(null);
      them.show(false);
      lines.endTheirs();
    },
    ink: (ink) => lines.receive(ink),
    hide: (next) => {
      setHide(next);
      setFound(false);
      them.show(!next && !!theirs);
    },
    touch: (at) => {
      if (theyDraw.current) return;
      setTheirs(at);
      if (at && !theirs && !hidden) feel(18);
      if (at) them.to(at.x * size.width, at.y * size.height, !theirs);
      if (!at) setFound(false);
      them.show(!!at && !hidden);
    },
    kiss: () => {
      const at = mine ?? theirs;
      if (!at) return;
      if (hide) {
        setFound(true);
        them.show(!!theirs);
      }
      // A heartbeat: two beats, the second one stronger.
      kissedAt.current = Date.now();
      Vibration.vibrate(KISS_BUZZ);
      setKissed(!!mine && !!theirs);
      // Between the two fingers.
      const other = theirs ?? at;
      setBurst((b) => ({ key: (b?.key ?? 0) + 1, x: ((at.x + other.x) / 2) * size.width, y: ((at.y + other.y) / 2) * size.height }));
    },
  });

  const lines = useLines(size, draw, sendInk, () => setDrew(true));

  // The closer your fingers get, the faster it beats.
  const apart = mine && theirs ? Math.hypot((mine.x - theirs.x) * size.width, (mine.y - theirs.y) * size.height) : Infinity;
  const beat = hidden || touching ? 0 : apart < 130 ? 260 : apart < 220 ? 430 : apart < 330 ? 700 : 0;
  useEffect(() => {
    if (!beat) return;
    const timer = setInterval(() => feel(beat < 300 ? 26 : 18), beat);
    return () => clearInterval(timer);
  }, [beat]);

  const onMove = (e: GestureResponderEvent) => {
    const { pageX, pageY } = e.nativeEvent;
    const at = { x: Math.max(0, Math.min(1, pageX / size.width)), y: Math.max(0, Math.min(1, pageY / size.height)) };
    if (!mine) feel(14);
    me.to(pageX, pageY, true);
    me.show(true);
    setMine(at);
    move(at);
  };
  const onLift = () => {
    me.show(false);
    setMine(null);
    move(null);
    if (found) {
      setFound(false);
      them.show(false);
    }
  };

  const toggle = () => {
    onLift();
    setDrew(false);
    setDraw(!draw);
    tellDraw(!draw);
  };

  const ask = async () => {
    setAsking(true);
    try {
      await api.callForKiss();
      toast(`${name} got a notification`);
    } catch (err) {
      toast(errorMessage(err), true);
    } finally {
      setAsking(false);
    }
  };

  const hint =
    state === 'elsewhere'
      ? 'It’s open on another phone of yours'
      : state === 'connecting'
        ? 'Connecting…'
        : !partnerHere
          ? `Waiting for ${name}`
          : draw
            ? drew
              ? ''
              : `Draw a little something for ${name}`
            : theyDrawNow
              ? `${name} is drawing`
              : hide
                ? found
                  ? 'You found each other'
                  : !mine
                    ? `Go and find ${name}`
                    : theirs
                      ? `${name} is close by somewhere`
                      : `Waiting for ${name}’s finger`
                : !mine
                  ? theirs
                    ? `${name} is here, reach for them`
                    : 'Rest your finger here'
                  : theirs
                    ? 'Come a little closer'
                    : `Waiting for ${name}’s finger`;

  return (
    <View
      style={s.screen}
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      onStartShouldSetResponder={() => !draw}
      onResponderTerminationRequest={() => false}
      onResponderGrant={onMove}
      onResponderMove={onMove}
      onResponderRelease={onLift}
      onResponderTerminate={onLift}
    >
      <ChatLiquid here both={partnerHere} splash={burst?.key} />
      <GlitterPrint at={them} clock={sparkles} ink="#FFE9EE" tip={colors.white} glow="#F2708D" />
      <GlitterPrint at={me} clock={sparkles} ink="#FDE8F1" tip={colors.white} glow="#EC6AA4" />
      <Sparkles bits={sparkles.bits} />
      <LiveLines pan={lines.pan} picture={lines.picture} drawing={draw} />
      {burst ? <HeartBurst key={burst.key} x={burst.x} y={burst.y} /> : null}

      <View style={[s.top, { paddingTop: insets.top + space(3) }]} pointerEvents="box-none">
        <IconButton icon="close" label="Close" onPress={() => router.back()} />
        <View style={{ flex: 1 }} />
        <IconButton
          icon={hide ? 'eye-outline' : 'eye-off-outline'}
          label={hide ? 'See each other' : 'Hide and seek'}
          disabled={state !== 'open'}
          onPress={() => tellHide(!hide)}
        />
        <IconButton
          icon={draw ? 'finger-print' : 'brush-outline'}
          label={draw ? 'Back to touch' : 'Draw'}
          disabled={state !== 'open'}
          onPress={toggle}
        />
      </View>
      <View style={[s.bottom, { paddingBottom: insets.bottom + space(8) }]} pointerEvents="box-none">
        <Animated.Text key={hint} entering={FadeIn.delay(150).duration(450)} exiting={FadeOut.duration(250)} style={s.hint}>
          {hint}
        </Animated.Text>
        {state === 'open' && !partnerHere ? (
          <Button title={`Ask ${name} to come`} icon="notifications" onPress={() => void ask()} loading={asking} />
        ) : null}
      </View>
    </View>
  );
}

function usePrint() {
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const on = useSharedValue(0);
  return {
    x,
    y,
    on,
    /** `jump`: straight there, else smoothly, to hide the gaps between updates. */
    to(nx: number, ny: number, jump: boolean) {
      x.set(jump ? nx : withTiming(nx, { duration: 70 }));
      y.set(jump ? ny : withTiming(ny, { duration: 70 }));
    },
    show: (yes: boolean) => on.set(yes ? withSpring(1, { damping: 13, stiffness: 190 }) : withTiming(0, { duration: 220 })),
  };
}

const KISS_BUZZ = [0, 60, 80, 180];
/** Blips this short and close feel like one gentle hum. */
const HUM = [0, 12, 40];

/** Quieter than ink, still readable on the pink. */
const SOFT = '#96485F';

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream, overflow: 'hidden' },
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(2),
    paddingHorizontal: space(5),
  },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0, alignItems: 'center', gap: space(4), paddingHorizontal: space(8) },
  hint: { fontSize: 16, fontWeight: '400', letterSpacing: 0.2, color: SOFT, textAlign: 'center' },
});
