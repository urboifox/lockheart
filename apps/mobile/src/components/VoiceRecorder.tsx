import { MAX_VOICE_MS, MIN_VOICE_MS } from '@lockheart/shared';
import {
  getRecordingPermissionsAsync,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  type RecordingOptions,
} from 'expo-audio';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, Vibration, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { errorMessage } from '../lib/api';
import { withPopup } from '../lib/ask-once';
import { colors, shadow, space } from '../lib/theme';
import { toast } from '../lib/toast';
import { loudness, shrinkWave, voiceTime } from '../lib/voice';
import { stopVoice } from '../lib/voice-player';
import { Icon } from './Icon';
import { LEVEL_MS, LiveWave } from './LiveWave';
import { Press } from './Press';
import { VoiceHearts } from './VoiceHearts';

/** One voice doesn't need more: clear to listen to, and a minute is about 180 KB. */
const OPTIONS: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  sampleRate: 24000,
  bitRate: 24000,
  isMeteringEnabled: true,
};
const CANCEL_AT = 110;
const LOCK_AT = 80;
const BACK = { duration: 260, easing: Easing.out(Easing.cubic) };
/** Levels kept for the moving dots. */
const ON_SCREEN = 60;

export type Recording = { uri: string; ms: number; wave: number[] };
/** `holding`: your finger is on it. `locked`: it goes on by itself. `ready`: stopped, waiting for you to send it. */
type Phase = 'idle' | 'holding' | 'locked' | 'ready';

type Props = {
  /** From the bottom of the box you write in, so the bar lies exactly over it. */
  bottom: number;
  onSend: (recording: Recording) => void;
  /** For your partner's screen. `sent`: it stopped because the message is coming. */
  onRecording: (now: 'on' | 'off' | 'sent') => void;
};

/** The microphone where the send button is. Tap it and it records by itself, or hold it and talk: slide left to cancel, up to let go of it. */
export function VoiceRecorder({ bottom, onSend, onRecording }: Props) {
  const recorder = useAudioRecorder(OPTIONS);
  const [phase, setPhaseState] = useState<Phase>('idle');
  const now = useRef<Phase>('idle');
  const setPhase = (next: Phase) => {
    now.current = next;
    setPhaseState(next);
  };
  const [ms, setMs] = useState(0);
  const lasted = useRef(0);
  const all = useRef<number[]>([]);
  /** Counts the tries, so a slow start of an old one is noticed. */
  const turn = useRef(0);
  /** There's one recorder: the next recording waits until the last one is really over. */
  const stopping = useRef<Promise<string | null>>(Promise.resolve(null));
  /** Where your finger went down. The gesture itself only counts from its first move, and a quick slide is mostly that. */
  const from = useRef({ x: 0, y: 0 });
  /** Your finger already left again. */
  const tapped = useRef(false);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  const levels = useSharedValue<number[]>([]);
  const level = useSharedValue(0);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const held = useSharedValue(0);
  const blink = useSharedValue(1);

  /** The button glides back to its place, without a bounce. */
  const settle = () => {
    held.set(withTiming(0, BACK));
    x.set(withTiming(0, BACK));
    y.set(withTiming(0, BACK));
  };

  const calm = () => {
    clearInterval(timer.current);
    level.set(withTiming(0, BACK));
    settle();
    cancelAnimation(blink);
  };

  const stop = (): Promise<string | null> => {
    const done = stopping.current.then(async () => {
      try {
        await recorder.stop();
      } catch {
        // It had only just started: there's nothing in it.
      }
      return recorder.uri;
    });
    stopping.current = done;
    return done;
  };

  const cancel = async () => {
    turn.current++;
    onRecording('off');
    calm();
    setPhase('idle');
    await stop();
  };

  /** Stopped but kept: the time is up, or the app went to the background. */
  const rest = async () => {
    calm();
    onRecording('off');
    setPhase('ready');
    await stop();
  };

  const send = async () => {
    // The second tap of a double tap: it just started.
    if (now.current === 'locked' && lasted.current < MIN_VOICE_MS) return;
    const length = lasted.current;
    const wave = shrinkWave(all.current);
    const stopped = now.current === 'ready';
    turn.current++;
    calm();
    setPhase('idle');
    const uri = stopped ? recorder.uri : await stop();
    if (length < MIN_VOICE_MS || !uri) {
      onRecording('off');
      return toast('That was too short');
    }
    onRecording('sent');
    onSend({ uri, ms: length, wave });
  };

  const listen = () => {
    const status = recorder.getStatus();
    if (!status.isRecording) return;
    const loud = loudness(status.metering);
    all.current.push(loud);
    levels.set(all.current.slice(-ON_SCREEN));
    level.set(withTiming(loud, { duration: LEVEL_MS * 1.6 }));
    lasted.current = status.durationMillis;
    setMs(status.durationMillis);
    if (status.durationMillis >= MAX_VOICE_MS) void rest();
  };

  const start = async () => {
    if (now.current !== 'idle') return;
    const mine = ++turn.current;
    const permission = await getRecordingPermissionsAsync();
    if (!permission.granted) {
      const asked = permission.canAskAgain ? await withPopup(requestRecordingPermissionsAsync) : permission;
      // Your finger left for the popup, so this one is over either way.
      return toast(asked.granted ? 'Now tap the microphone and talk' : 'Allow the microphone in your phone’s settings', !asked.granted);
    }
    if (mine !== turn.current) return;
    stopVoice();
    lasted.current = 0;
    all.current = [];
    levels.set([]);
    setMs(0);
    setPhase(tapped.current ? 'locked' : 'holding');
    Vibration.vibrate(14);
    if (!tapped.current) held.set(withSpring(1, { damping: 20, stiffness: 210 }));
    blink.set(1);
    blink.set(withRepeat(withTiming(0.25, { duration: 620, easing: Easing.inOut(Easing.quad) }), -1, true));
    try {
      await stopping.current;
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, interruptionMode: 'doNotMix' });
      await recorder.prepareToRecordAsync();
      // Let go before it even started.
      if (mine !== turn.current) return void stop();
      recorder.record();
      onRecording('on');
      timer.current = setInterval(listen, LEVEL_MS);
    } catch (err) {
      calm();
      setPhase('idle');
      toast(`Couldn’t record. ${errorMessage(err)}`, true);
    }
  };

  /** Far enough to the left is never mind, far enough up is hands free. */
  const slid = (dx: number, dy: number) => {
    if (dx < -CANCEL_AT) {
      Vibration.vibrate(10);
      void cancel();
      return true;
    }
    if (dy < -LOCK_AT) {
      Vibration.vibrate(22);
      goOn();
      return true;
    }
    return false;
  };

  /** Records on without your finger. */
  const goOn = () => {
    settle();
    setPhase('locked');
  };

  /** Your finger left: after a tap it goes on by itself, after talking it's sent. */
  const letGo = () => {
    if (lasted.current < MIN_VOICE_MS) goOn();
    else void send();
  };

  const pan = usePanGesture({
    runOnJS: true,
    minDistance: 0,
    maxPointers: 1,
    onBegin: (e) => {
      from.current = { x: e.absoluteX, y: e.absoluteY };
      tapped.current = false;
      void start();
    },
    onUpdate: (e) => {
      if (now.current !== 'holding') return;
      const dx = e.absoluteX - from.current.x;
      const dy = e.absoluteY - from.current.y;
      x.set(Math.min(0, dx));
      y.set(Math.min(0, dy));
      slid(dx, dy);
    },
    // A quick slide can end before its last move was told: where the finger ended up counts.
    onDeactivate: (e) => {
      if (now.current === 'holding' && !slid(e.absoluteX - from.current.x, e.absoluteY - from.current.y)) letGo();
    },
    // A finger that never moved only gets here.
    onFinalize: () => {
      if (now.current === 'holding') letGo();
      // Let go while it was still starting.
      else if (now.current === 'idle') tapped.current = true;
    },
  });

  const leave = useEffectEvent(() => {
    if (now.current === 'holding' || now.current === 'locked') void rest();
  });
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') leave();
    });
    return () => {
      sub.remove();
      clearInterval(timer.current);
    };
  }, []);

  const button = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() * 0.5 }, { translateY: y.get() * 0.5 }, { scale: 1 + 0.42 * held.get() }],
  }));
  const halo = useAnimatedStyle(() => ({
    opacity: 0.26 * held.get(),
    transform: [{ scale: 1 + (0.25 + 1.25 * level.get()) * held.get() }],
  }));
  // A heart that beats with your voice.
  const dot = useAnimatedStyle(() => ({ transform: [{ scale: 0.86 + 0.16 * blink.get() + 0.5 * level.get() }] }));
  const hint = useAnimatedStyle(() => ({ opacity: 1 + x.get() / CANCEL_AT, transform: [{ translateX: x.get() * 0.35 }] }));
  const lock = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() * 0.3 }] }));

  const busy = phase !== 'idle';
  const hands = phase === 'locked' || phase === 'ready';
  return (
    <>
      {busy ? (
        <Animated.View entering={FadeIn.duration(130)} exiting={FadeOut.duration(130)} style={[s.bar, { bottom }]}>
          {hands ? (
            <Press onPress={() => void cancel()} style={s.trash} hitSlop={6} accessibilityLabel="Throw away">
              <Icon name="trash-outline" size={21} color={colors.roseDark} />
            </Press>
          ) : (
            <Animated.View style={dot}>
              <Icon name="heart" size={16} color={colors.rose} />
            </Animated.View>
          )}
          <Text style={s.time}>{voiceTime(ms)}</Text>
          <LiveWave levels={levels} moving={phase !== 'ready'} />
          {phase === 'holding' ? (
            <Animated.View style={[s.hint, hint]}>
              <Icon name="chevron-back" size={15} color={colors.muted} />
              <Text style={s.hintText}>Cancel</Text>
            </Animated.View>
          ) : null}
        </Animated.View>
      ) : null}
      {phase === 'holding' || phase === 'locked' ? (
        <Animated.View exiting={FadeOut.duration(260)} style={StyleSheet.absoluteFill} pointerEvents="none">
          <VoiceHearts level={level} right={space(4)} bottom={bottom + 14} />
        </Animated.View>
      ) : null}
      {phase === 'holding' ? (
        <Animated.View
          entering={FadeInDown.duration(200)}
          exiting={FadeOut.duration(120)}
          style={[s.lockSpot, { bottom: bottom + 72 }]}
          pointerEvents="none"
        >
          <Animated.View style={[s.lock, lock]}>
            <Icon name="lock-closed" size={17} color={colors.roseDark} />
            <Icon name="chevron-up" size={17} color={colors.roseSoft} />
          </Animated.View>
        </Animated.View>
      ) : null}
      {hands ? (
        <Press onPress={() => void send()} ripple="white" style={s.mic} accessibilityLabel="Send voice message">
          <Icon name="arrow-up" size={24} color={colors.white} />
        </Press>
      ) : (
        <GestureDetector gesture={pan}>
          {/* Only the picture goes with your finger: this stays, so holding again right after a cancel works too. */}
          <View collapsable={false} accessibilityRole="button" accessibilityLabel="Record a voice message">
            <Animated.View style={button} pointerEvents="none">
              <Animated.View style={[s.mic, s.halo, halo]} />
              <View style={s.mic}>
                <Icon name="mic" size={23} color={colors.white} />
              </View>
            </Animated.View>
          </View>
        </GestureDetector>
      )}
    </>
  );
}

const SIZE = 46;
const s = StyleSheet.create({
  mic: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    backgroundColor: colors.rose,
    alignItems: 'center',
    justifyContent: 'center',
  },
  halo: { position: 'absolute' },
  // Over the photo button and the box you write in.
  bar: {
    position: 'absolute',
    left: space(4),
    right: space(4) + SIZE + space(2),
    height: SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(2.5),
    paddingHorizontal: space(3.5),
    borderRadius: SIZE / 2,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  trash: { width: 34, height: 34, borderRadius: 17, marginLeft: -space(2), alignItems: 'center', justifyContent: 'center' },
  time: { fontSize: 15, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'], minWidth: 34 },
  // Clear of the microphone, which grows over the end of the bar.
  hint: { flexDirection: 'row', alignItems: 'center', marginRight: space(3.5) },
  hintText: { fontSize: 14, fontWeight: '600', color: colors.muted },
  lockSpot: { position: 'absolute', right: space(4), width: SIZE, alignItems: 'center' },
  lock: {
    width: 38,
    height: 64,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.white,
    ...shadow.card,
  },
});
