import { VOICE_DOTS, type Voice } from '@lockheart/shared';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, useAnimatedReaction } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { errorMessage } from '../lib/api';
import { colors } from '../lib/theme';
import { toast } from '../lib/toast';
import { canVoice, voiceTime } from '../lib/voice';
import { Icon } from './Icon';
import { DOT, GAP, PlayingWave, tall, VoiceHalo, WAVE_HEIGHT } from './PlayingWave';
import { Press } from './Press';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- only in builds that have it, see lib/voice
const sound = canVoice ? (require('../lib/voice-player') as typeof import('../lib/voice-player')) : null;
const NOTHING = { id: null, playing: false, loading: false, rate: 1 };
const usePlayer = sound?.usePlayer ?? (() => NOTHING);

const WIDTH = VOICE_DOTS * DOT + (VOICE_DOTS - 1) * GAP;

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

/** A voice message: its own shape in dots, that fill up while you listen. Tap along them to jump. */
export function VoiceBubble({ id, voice, mine, localUri, onListen, onLongPress, children }: Props) {
  const player = usePlayer();
  const current = player.id === id;
  const fresh = !mine && !voice.played;

  const play = (from?: number) => {
    if (!sound) return toast('Update Lockheart to listen to voice messages', true);
    if (fresh) onListen();
    sound.toggleVoice({ id, ms: voice.ms, localUri, from }).catch((err) => toast(errorMessage(err), true));
  };

  return (
    <View style={s.row}>
      <View>
        {current && player.playing && sound ? <VoiceHalo wave={voice.wave} progress={sound.progress} /> : null}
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
        <Pressable
          onPress={(e) => {
            const to = Math.max(0, Math.min(1, e.nativeEvent.locationX / WIDTH));
            if (current && !player.loading) sound?.seekVoice(to);
            else play(to);
          }}
          onLongPress={onLongPress}
          hitSlop={{ top: 8, bottom: 4 }}
          accessibilityLabel="Jump to a part"
        >
          <View style={s.wave} pointerEvents="none">
            {voice.wave.map((level, i) => (
              <View key={i} style={[s.dot, { height: tall(level / 100), backgroundColor: mine ? '#E29AAC' : colors.roseSoft }]} />
            ))}
            {current && sound ? (
              <PlayingWave wave={voice.wave} progress={sound.progress} playing={player.playing} off={mine ? QUIET.mine : QUIET.theirs} />
            ) : null}
          </View>
        </Pressable>
        <View style={s.foot}>
          <Icon name="mic" size={13} color={mine && voice.played ? colors.roseDark : fresh ? colors.rose : colors.muted} />
          {current ? (
            <>
              <Elapsed ms={voice.ms} />
              <Animated.View entering={FadeIn.duration(160)}>
                <Pressable
                  onPress={() => sound?.nextRate()}
                  hitSlop={{ top: 8, bottom: 12, left: 8, right: 14 }}
                  style={[s.rate, { backgroundColor: mine ? 'rgba(255,255,255,0.62)' : colors.blush }]}
                  accessibilityLabel={`Speed ${player.rate}`}
                >
                  <Text style={s.rateText}>{player.rate}×</Text>
                </Pressable>
              </Animated.View>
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
function Elapsed({ ms }: { ms: number }) {
  const [at, setAt] = useState(0);
  useAnimatedReaction(
    () => Math.floor(((sound?.progress.get() ?? 0) * ms) / 1000),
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
