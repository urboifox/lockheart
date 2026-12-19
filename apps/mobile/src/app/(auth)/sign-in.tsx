import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, ErrorText, Field, Screen, Title } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { colors, shadow } from '../../lib/theme';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Icon } from '../../components/Icon';

export default function SignIn() {
  const { signIn } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await signIn(await api.login(username, password));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <Animated.View entering={FadeIn.duration(400)} style={s.logo}>
          <Icon name="heart" size={44} color={colors.white} />
        </Animated.View>
        <Title sub="Little drawings, straight to each other's lock screen.">Lockheart</Title>
        <Field
          label="Username or email"
          value={username}
          onChangeText={setUsername}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          textContentType="username"
        />
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="current-password"
          onSubmitEditing={submit}
        />
        <Pressable
          onPress={() => router.push({ pathname: '/(auth)/sign-in-forgot', params: { username: username.trim() } })}
          hitSlop={10}
          accessibilityRole="link"
          style={s.forgot}
        >
          {({ pressed }) => <Text style={[s.forgotText, pressed && { opacity: 0.6 }]}>Forgot your password?</Text>}
        </Pressable>
        <ErrorText>{error}</ErrorText>
        <Button title="Sign in" onPress={submit} loading={busy} disabled={!username || !password} />
        <View style={{ height: 24 }} />
        <Text style={{ textAlign: 'center', color: colors.muted }}>New here?</Text>
        <Button title="Create an account" variant="secondary" onPress={() => router.push('/(auth)/sign-up')} />
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  forgot: { alignSelf: 'flex-end', marginTop: -6, marginBottom: 14 },
  forgotText: { fontSize: 14, fontWeight: '700', color: colors.roseDark },
  logo: {
    alignSelf: 'center',
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: colors.rose,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    ...shadow.float,
  },
});
