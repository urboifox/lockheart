import { VOICE_DOTS, type Voice } from '@lockheart/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, useAnimatedReaction, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { errorMessage } from '../lib/api';
import { colors } from '../lib/theme';
import { toast } from '../lib/toast';
import { canVoice, voiceTime } from '../lib/voice';
import { Icon } from './Icon';
import { DOT, GAP, PlayingWave, tall, useOwnProgress, VoiceHalo, WAVE_HEIGHT, type Place } from './PlayingWave';
import { Press } from './Press';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- only in builds that have it, see lib/voice
const sound = canVoice ? (require('../lib/voice-player') as typeof import('../lib/voice-player')) : null;
const NOTHING = { id: null, playing: false, loading: false, dragging: false, rate: 1 };
const usePlayer = sound?.usePlayer ?? (() => NOTHING);
const usePlayerId = sound?.usePlayerId ?? (() => null);

/** For a screen with voice messages: leaving it pauses the one that plays. */
export function usePauseOnLeave() {
  useFocusEffect(useCallback(() => () => sound?.pauseVoice(), []));
}

/** For a list of them: when one ends, the next one plays by itself. `find` has to stay the same function. */
export function usePlayAfter(find: (id: string) => { id: string; ms: number; localUri?: string } | null) {
  useFocusEffect(useCallback(() => sound?.playAfter(find), [find]));
}

const TOP = { elevation: 2 };
const NEXT = { elevation: 1 };

/**
 * For a list of them: how high a row lies, so the hearts float over the messages above it. The one that just ended
 * stays up while it fades. Elevation and not `zIndex`, which can take the row out and put it back, under your finger.
 */
export function useVoiceHeight() {
  const id = usePlayerId();
  const [{ now, before }, setRows] = useState<{ now: string | null; before: string | null }>({ now: id, before: null });
  if (now !== id) setRows({ now: id, before: now });
  useEffect(() => {
    if (!before) return;
    const faded = setTimeout(() => setRows((r) => ({ ...r, before: null })), 600);
    return () => clearTimeout(faded);
  }, [before]);
  return (row: string) => (row === now ? TOP : row === before ? NEXT : null);
}

const WIDTH = VOICE_DOTS * DOT + (VOICE_DOTS - 1) * GAP;
/** A place on the wave as 0 to 1. */
const along = (x: number) => {
  'worklet';
  return Math.max(0, Math.min(1, x / WIDTH));
};

type Props = {
  id: string;
  voice: Voice;
  mine: boolean;
  localUri?: string;
  /** It's being listened to for the first time. */
  onListen: () => void;
  onLongPress?: () => void;
  /** The time and the checks. */
  children?: ReactNode;
};

/** A voice message: its own shape in dots, that fill up while you listen. Tap or drag along them to jump. */
export function VoiceBubble({ id, voice, mine, localUri, onListen, onLongPress, children }: Props) {
  const player = usePlayer();
  const current = player.id === id;
  const fresh = !mine && !voice.played;

  const it = { id, ms: voice.ms, localUri };
  const fail = (err: unknown) => toast(errorMessage(err), true);
  const play = (from?: number) => {
    if (!sound) return toast('Update Lockheart to listen to voice messages', true);
    if (fresh) onListen();
    (from == null ? sound.toggleVoice(it) : sound.jumpVoice(it, from)).catch(fail);
  };

  const grip = useSharedValue(0);
  const grab = (to: number) => sound?.grabVoice(it, to);
  const drop = (to: number) => {
    if (fresh) onListen();
    sound?.dropVoice(it, to).catch(fail);
  };
  const progress = sound?.progress;
  const place = sound && { id, progress: sound.progress, owner: sound.owner };
  const drag = usePanGesture({
    enabled: !!sound,
    maxPointers: 1,
    // Before the swipe that answers a message, and never while you scroll.
    activeOffsetX: [-5, 5],
    failOffsetY: [-12, 12],
    hitSlop: { top: 10, bottom: 4, left: 4, right: 10 },
    onActivate: (e) => {
      'worklet';
      grip.set(withTiming(1, { duration: 120 }));
      scheduleOnRN(grab, along(e.x));
    },
    onUpdate: (e) => {
      'worklet';
      progress?.set(along(e.x));
    },
    onFinalize: (e) => {
      'worklet';
      // Also after a drag that Android broke off. One that never began was only a touch.
      if (!grip.get()) return;
      grip.set(withTiming(0, { duration: 160 }));
      scheduleOnRN(drop, progress?.get() ?? along(e.x));
    },
  });

  return (
    <View style={s.row}>
      <View>
        {current && player.playing && place ? <VoiceHalo wave={voice.wave} place={place} /> : null}
        <Press
          onPress={() => play()}
          onLongPress={onLongPress}
          ripple="white"
          style={s.play}
          hitSlop={6}
          accessibilityLabel={current && player.playing ? 'Pause' : 'Play voice message'}
        >
          {current && player.loading ? (
            <ActivityIndicator color={colors.white} />
          ) : (
            // A triangle is heavier on its left, so in the exact middle it looks off.
            <View style={current && player.playing ? s.pauseIcon : s.playIcon}>
              <Icon name={current && player.playing ? 'pause' : 'play'} size={22} color={colors.white} />
            </View>
          )}
        </Press>
      </View>
      <View>
        <GestureDetector gesture={drag}>
          <Pressable
            onPress={(e) => play(along(e.nativeEvent.locationX))}
            onLongPress={onLongPress}
            hitSlop={{ top: 8, bottom: 4 }}
            accessibilityLabel="Jump to a part"
          >
            <View style={s.wave} pointerEvents="none">
              {voice.wave.map((level, i) => (
                <View key={i} style={[s.dot, { height: tall(level / 100), backgroundColor: mine ? '#E29AAC' : colors.roseSoft }]} />
              ))}
              {place ? (
                <PlayingWave
                  wave={voice.wave}
                  place={place}
                  current={current}
                  playing={current && (player.playing || player.dragging)}
                  grip={grip}
                  off={mine ? QUIET.mine : QUIET.theirs}
                />
              ) : null}
            </View>
          </Pressable>
        </GestureDetector>
        <View style={s.foot}>
          <Icon name="mic" size={13} color={mine && voice.played ? colors.roseDark : fresh ? colors.rose : colors.muted} />
          {current && place ? (
            <>
              <Elapsed ms={voice.ms} place={place} />
              {player.playing ? (
                <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)}>
                  <Pressable
                    onPress={() => sound?.nextRate()}
                    hitSlop={{ top: 8, bottom: 12, left: 8, right: 14 }}
                    style={[s.rate, { backgroundColor: mine ? 'rgba(255,255,255,0.62)' : colors.blush }]}
                    accessibilityLabel={`Speed ${player.rate}`}
                  >
                    <Text style={s.rateText}>{player.rate}×</Text>
                  </Pressable>
                </Animated.View>
              ) : null}
            </>
          ) : (
            <Text style={[s.length, fresh && s.fresh]}>{voiceTime(Math.max(1000, voice.ms))}</Text>
          )}
          <View style={{ flex: 1 }} />
          {children}
        </View>
      </View>
    </View>
  );
}

/** The dots that weren't played yet, as red, green, blue. */
const QUIET = { mine: [226, 154, 172], theirs: [247, 169, 186] };

/** How far it is, in seconds. Only drawn again when the second changes. */
function Elapsed({ ms, place }: { ms: number; place: Place }) {
  const progress = useOwnProgress(place);
  const [at, setAt] = useState(0);
  useAnimatedReaction(
    () => Math.floor((progress.get() * ms) / 1000),
    (now, before) => {
      if (now !== before) scheduleOnRN(setAt, now);
    },
  );
  return <Text style={s.length}>{voiceTime(at * 1000)}</Text>;
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  play: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.rose,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wave: { width: WIDTH, height: WAVE_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: GAP },
  dot: { width: DOT, borderRadius: DOT / 2 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 20, width: WIDTH },
  length: { fontSize: 12, color: colors.muted, fontVariant: ['tabular-nums'] },
  fresh: { color: colors.roseDark, fontWeight: '800' },
  rate: { marginLeft: 5, minWidth: 30, height: 18, paddingHorizontal: 6, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  rateText: { fontSize: 11, lineHeight: 14, fontWeight: '800', color: colors.roseDark },
  playIcon: { marginLeft: 3.2, marginTop: 0.8 },
  pauseIcon: { marginLeft: 0.8, marginTop: 0.8 },
});
