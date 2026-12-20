import { closestFingers, KISS_APART, MAX_FINGERS, type Finger } from '@lockheart/shared';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Vibration, View, type GestureResponderEvent, type NativeTouchEvent } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChatLiquid } from '../components/ChatLiquid';
import { HeartBurst } from '../components/HeartBurst';
import { LiveLines, useLines } from '../components/LiveLines';
import { Button, IconButton } from '../components/ui';
import { looksOf, useWarmth, WarmGlow } from '../components/WarmGlow';
import { api, errorMessage } from '../lib/api';
import { colors, space } from '../lib/theme';
import { toast } from '../lib/toast';
import { useCouple } from '../lib/use-couple';
import { useTouch } from '../lib/use-touch';
import { TouchShape, type PressedShape } from '../../modules/touch-shape';

/**
 * You both hold your fingers on the screen and see each other's warmth. When they meet, it's a kiss.
 * Either of you can also draw: glowing lines, live on both phones. They fade after a few seconds, or stay if one of you wants.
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
  const warmth = useWarmth();
  /** How much of each finger lies on the screen, on phones that measure it. */
  const shapes = useRef<PressedShape[]>([]);
  const touches = useRef<readonly NativeTouchEvent[]>([]);
  const [draw, setDraw] = useState(false);
  /** Something drawn since you picked up the brush: the hint can go. */
  const [drew, setDrew] = useState(false);
  // Refs too: the first point can come in before the next render.
  const theyDraw = useRef(false);
  const [theyDrawNow, setTheyDrawNow] = useState(false);

  /** Whether the lines stay, for both of you. */
  const [keep, setKeep] = useState(false);

  /** From the kiss until your fingers come apart (the server goes by the same distance). */
  const [kissed, setKissed] = useState(false);
  const closest = mine && theirs ? closestFingers(mine, theirs) : null;
  const touching = kissed && !!closest && closest.far <= KISS_APART;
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
    setKeep: tellKeep,
    sendInk,
  } = useTouch({
    // Your partner's finger starts or stops drawing; yours stays what it is.
    mode: (next) => {
      theyDraw.current = next;
      setTheyDrawNow(next);
      setTheirs(null);
      warmth.show(1, []);
      lines.endTheirs();
    },
    ink: (ink, again, own) => lines.receive(ink, again, own),
    keep: (next) => {
      setKeep(next);
      lines.setKeep(next);
      if (next !== keep) toast(next ? 'Your drawings stay now' : 'Your drawings fade again');
    },
    touch: (at) => {
      if (theyDraw.current) return;
      setTheirs(at);
      if (at && !theirs) feel(18);
      warmth.show(1, looksOf(at, size));
    },
    kiss: () => {
      const at = mine ?? theirs;
      if (!at) return;
      // A heartbeat: two beats, the second one stronger.
      kissedAt.current = Date.now();
      Vibration.vibrate(KISS_BUZZ);
      setKissed(!!mine && !!theirs);
      // Between the two fingers.
      const { a, b: other } = closest ?? { a: at, b: at };
      setBurst((b) => ({ key: (b?.key ?? 0) + 1, x: ((a.x + other.x) / 2) * size.width, y: ((a.y + other.y) / 2) * size.height }));
    },
  });

  const lines = useLines(size, draw, sendInk, () => setDrew(true));

  // The closer your fingers get, the faster it beats.
  const apart = closest ? Math.hypot((closest.a.x - closest.b.x) * size.width, (closest.a.y - closest.b.y) * size.height) : Infinity;
  const beat = touching ? 0 : apart < 130 ? 260 : apart < 220 ? 430 : apart < 330 ? 700 : 0;
  useEffect(() => {
    if (!beat) return;
    const timer = setInterval(() => feel(beat < 300 ? 26 : 18), beat);
    return () => clearInterval(timer);
  }, [beat]);

  const showMine = () => {
    const round = (n: number) => Math.round(n * 1e4) / 1e4;
    const [first, ...more] = touches.current.slice(0, MAX_FINGERS).map(({ identifier, pageX, pageY }) => {
      const id = Number(identifier);
      const shape = shapes.current.find((f) => f[0] === id);
      return {
        x: round(Math.max(0, Math.min(1, pageX / size.width))),
        y: round(Math.max(0, Math.min(1, pageY / size.height))),
        id,
        s:
          shape &&
          ([round(Math.min(1, shape[1] / size.width)), round(Math.min(1, shape[2] / size.width)), shape[3] && round(shape[3])] as [
            number,
            number,
            number | null,
          ]),
      };
    });
    if (!first) return onLift();
    const at: Finger = more.length ? { ...first, more } : first;
    if (more.length + 1 > (mine ? 1 + (mine.more?.length ?? 0) : 0)) feel(14);
    warmth.show(0, looksOf(at, size));
    setMine(at);
    move(at);
  };
  const onFingers = (e: GestureResponderEvent) => {
    touches.current = e.nativeEvent.touches;
    // The next finger with the same number is another one.
    shapes.current = shapes.current.filter((f) => touches.current.some((t) => Number(t.identifier) === f[0]));
    showMine();
  };
  // Comes right after the touch itself, so a finger that just landed gets its shape now.
  const onShape = (fingers: PressedShape[]) => {
    const fresh = touches.current.some((t) => !shapes.current.some((f) => f[0] === Number(t.identifier)));
    shapes.current = fingers;
    if (fresh) showMine();
  };
  const onLift = () => {
    touches.current = [];
    shapes.current = [];
    warmth.show(0, []);
    setMine(null);
    move(null);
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
              : !mine
                ? theirs
                  ? `${name} is here, reach for them`
                  : 'Rest your finger here'
                : theirs
                  ? 'Come a little closer'
                  : `Waiting for ${name}’s finger`;

  return (
    <TouchShape style={s.screen} onShape={(e) => onShape(e.nativeEvent.fingers)}>
      <View
        style={s.screen}
        onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
        onStartShouldSetResponder={() => !draw}
        onResponderTerminationRequest={() => false}
        onResponderStart={onFingers}
        onResponderMove={onFingers}
        onResponderEnd={onFingers}
        onResponderRelease={onLift}
        onResponderTerminate={onLift}
      >
        <ChatLiquid here both={partnerHere} splash={burst?.key} />
        <WarmGlow warmth={warmth} />
        <LiveLines pan={lines.pan} picture={lines.picture} drawing={draw} />
        {burst ? <HeartBurst key={burst.key} x={burst.x} y={burst.y} /> : null}

        <View style={[s.top, { paddingTop: insets.top + space(3) }]} pointerEvents="box-none">
          <IconButton icon="close" label="Close" onPress={() => router.back()} />
          <View style={{ flex: 1 }} />
          <IconButton
            icon={keep ? 'infinite' : 'timer-outline'}
            label={keep ? 'Let drawings fade' : 'Let drawings stay'}
            disabled={state !== 'open'}
            onPress={() => tellKeep(!keep)}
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
    </TouchShape>
  );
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
