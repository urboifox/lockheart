import { PASSWORD_MIN } from '@lockheart/shared';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { CODE_LENGTH, CodeField } from '../../components/CodeField';
import { SendAgain } from '../../components/SendAgain';
import { Button, ErrorText, Field, Muted, Screen, Title } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { toast } from '../../lib/toast';

/** A code to your confirmed email, then a new password. */
export default function Forgot() {
  const { signIn } = useAuth();
  const params = useLocalSearchParams<{ username?: string }>();
  const [who, setWho] = useState(params.username ?? '');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const ask = () =>
    run(async () => {
      await api.forgotPassword(who.trim());
      setSent(true);
    });
  const reset = () => {
    if (password.length < PASSWORD_MIN) return setError(`Password must be at least ${PASSWORD_MIN} characters.`);
    return run(async () => {
      await signIn(await api.resetPassword(who.trim(), code, password));
      toast('Your new password is set');
    });
  };

  if (!sent) {
    return (
      <Screen>
        <Title sub="We’ll email you a code to choose a new one.">Forgot your password?</Title>
        <Field
          label="Username or email"
          value={who}
          onChangeText={setWho}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          autoFocus
          onSubmitEditing={() => void (who.trim() && ask())}
        />
        <ErrorText>{error}</ErrorText>
        <Button title="Send me a code" onPress={() => void ask()} loading={busy} disabled={!who.trim()} />
        <Muted style={{ marginTop: 12, textAlign: 'center' }}>
          This only works if you added an email to your account and confirmed it.
        </Muted>
      </Screen>
    );
  }
  return (
    <Screen>
      <Title sub={`If ${who.trim()} has a confirmed email, the code is there now. Check your spam folder too.`}>Check your email</Title>
      <CodeField value={code} onChange={setCode} />
      <Field
        label={`New password (at least ${PASSWORD_MIN} characters)`}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
      />
      <ErrorText>{error}</ErrorText>
      <Button title="Save and sign in" onPress={() => void reset()} loading={busy} disabled={code.length !== CODE_LENGTH || !password} />
      <SendAgain send={() => api.forgotPassword(who.trim())} />
      <Button
        title="Use another account"
        variant="ghost"
        onPress={() => {
          setSent(false);
          setCode('');
          setError(null);
        }}
      />
      <Muted style={{ marginTop: 8, textAlign: 'center' }}>Your other phones will be signed out.</Muted>
    </Screen>
  );
}
