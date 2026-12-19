import { JAR_SIZE, type Jar, type JarMemory } from '@lockheart/shared';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, Vibration, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../components/Icon';
import { JarHearts } from '../components/JarHearts';
import { Button, Muted } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { refreshMoments } from '../lib/moments';
import { colors, space } from '../lib/theme';
import { toast } from '../lib/toast';

/** Every message, drawing and heart tap of you two is a heart in here. Full, it opens with an old memory. */
export default function LoveJar() {
  const insets = useSafeAreaInsets();
  const [jar, setJar] = useState<Jar | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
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

  const pop = async () => {
    setOpening(true);
    try {
      const { memory, hearts, opened } = await api.openJar();
      if (memory?.kind === 'moment') await refreshMoments().catch(() => {});
      Vibration.vibrate(40);
      setOpen(true);
      timer.current = setTimeout(() => {
        setOpen(false);
        setOpening(false);
        setJar({ hearts, opened });
        show(memory);
      }, 1700);
    } catch (err) {
      setOpening(false);
      toast(errorMessage(err), true);
      // Your partner may have opened it just now.
      api.jar().then(setJar, () => {});
    }
  };

  if (!jar) {
    return <View style={s.center}>{error ? <Muted>{error}</Muted> : <ActivityIndicator color={colors.rose} size="large" />}</View>;
  }
  const full = jar.hearts >= JAR_SIZE;
  return (
    <View style={[s.screen, { paddingTop: insets.top + HEADER, paddingBottom: insets.bottom + space(6) }]}>
      <View style={s.stage}>
        {/* Not running behind another screen; new hearts or an emptied jar start it fresh. */}
        {focused ? <JarHearts key={`${jar.opened}-${jar.hearts}`} count={jar.hearts} open={open} /> : null}
      </View>
      <Animated.View entering={FadeIn.duration(300)} style={s.texts}>
        <Text style={s.count}>{open ? 'Here it comes' : full ? 'It’s full!' : `${jar.hearts} of ${JAR_SIZE} hearts`}</Text>
        <Muted style={{ textAlign: 'center' }}>
          {open
            ? 'An old memory of you two.'
            : full
              ? 'There’s an old memory of you two inside.'
              : 'Every message, drawing and heart tap drops one in.'}
        </Muted>
        {jar.opened ? (
          <View style={s.opened}>
            <Icon name="heart" size={14} color={colors.rose} />
            <Text style={s.openedText}>{jar.opened === 1 ? '1 jar opened together' : `${jar.opened} jars opened together`}</Text>
          </View>
        ) : null}
      </Animated.View>
      {full ? (
        <Button
          title="Open it"
          icon="heart"
          onPress={() => void pop()}
          loading={opening && !open}
          disabled={open}
          style={open ? s.gone : undefined}
          big
        />
      ) : null}
    </View>
  );
}

/** The header lies over the screen, so the hearts can fly past it. */
const HEADER = 56;

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(8), backgroundColor: colors.cream },
  screen: { flex: 1, backgroundColor: colors.cream, paddingHorizontal: space(6), gap: space(6) },
  // Still takes its place, so nothing jumps.
  gone: { opacity: 0 },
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
