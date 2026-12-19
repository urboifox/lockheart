import { PAIR_CODE_LENGTH } from '@lockheart/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Share, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { Button, ErrorText, Field, Muted, Screen, Title } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { colors, radius } from '../lib/theme';

export default function Pair() {
  const { me, setMe, refreshMe, signOut } = useAuth();
  const [mode, setMode] = useState<'choose' | 'show' | 'enter'>('choose');
  const [code, setCode] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // While showing a code, poll so we notice the partner joining even if push isn't set up yet.
  useEffect(() => {
    if (mode !== 'show') return;
    const t = setInterval(() => void refreshMe(), 4000);
    return () => clearInterval(t);
  }, [mode, refreshMe]);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      setCode((await api.pairCreate()).code);
      setMode('show');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      setMe(await api.pairJoin(input));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Title sub="One of you shows a code, the other types it in. That's it — just the two of you.">
        {me?.displayName ? `Hi ${me.displayName}, let's pair up` : "Let's pair up"}
      </Title>

      {me?.emailPending ? (
        <Button title="Confirm your email" icon="mail-outline" variant="ghost" onPress={() => router.push('/settings-email')} />
      ) : null}

      {mode === 'choose' && (
        <Animated.View entering={FadeInDown.duration(350)}>
          <Button title="Show my code" icon="qr-code-outline" onPress={create} loading={busy} big />
          <Button title="Enter my partner’s code" icon="keypad-outline" variant="secondary" onPress={() => setMode('enter')} big />
        </Animated.View>
      )}

      {mode === 'show' && code && (
        <Animated.View entering={FadeInDown.duration(350)} style={{ alignItems: 'center' }}>
          <Animated.View entering={FadeIn.duration(300)}>
            <Text style={s.code} selectable>
              {code}
            </Text>
          </Animated.View>
          <Muted style={{ textAlign: 'center', marginBottom: 16 }}>
            Ask your partner to open Lockheart and tap “Enter my partner’s code”. This screen moves on by itself once they do.
          </Muted>
          <Button title="Share code" icon="share-outline" variant="secondary" onPress={() => Share.share({ message: `Our Lockheart code: ${code}` })} />
          <Button title="Back" variant="ghost" onPress={() => setMode('choose')} />
        </Animated.View>
      )}

      {mode === 'enter' && (
        <Animated.View entering={FadeInDown.duration(350)}>
          <Field
            label="Partner’s code"
            value={input}
            onChangeText={(t) => setInput(t.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, PAIR_CODE_LENGTH))}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={PAIR_CODE_LENGTH}
            style={[s.input]}
            onSubmitEditing={join}
          />
          <Button title="Pair" icon="heart" onPress={join} loading={busy} disabled={input.length !== PAIR_CODE_LENGTH} />
          <Button title="Back" variant="ghost" onPress={() => setMode('choose')} />
        </Animated.View>
      )}

      <ErrorText>{error}</ErrorText>
      <View style={{ flex: 1 }} />
      <Button title="Sign out" variant="ghost" onPress={signOut} />
    </Screen>
  );
}

const s = StyleSheet.create({
  code: {
    fontSize: 48,
    fontWeight: '800',
    letterSpacing: 10,
    color: colors.rose,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    paddingVertical: 20,
    paddingHorizontal: 28,
    marginVertical: 24,
    overflow: 'hidden',
  },
  input: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    paddingVertical: 14,
    fontSize: 32,
    letterSpacing: 8,
    textAlign: 'center',
    fontWeight: '800',
    color: colors.ink,
  },
});
