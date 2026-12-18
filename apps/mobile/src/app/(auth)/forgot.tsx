import { PASSWORD_MIN } from '@lockheart/shared';
import { useState } from 'react';
import { Button, ErrorText, Field, Muted, Screen, Title } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';

export default function Forgot() {
  const { signIn } = useAuth();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendCode = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.forgot(email);
      setStep('code');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (password.length < PASSWORD_MIN) return setError(`Password must be at least ${PASSWORD_MIN} characters.`);
    setBusy(true);
    setError(null);
    try {
      await signIn(await api.reset(email, code, password));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (step === 'email') {
    return (
      <Screen>
        <Title sub="We'll email you a 6-digit code.">Reset password</Title>
        <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
        <ErrorText>{error}</ErrorText>
        <Button title="Send code" onPress={sendCode} loading={busy} disabled={!email} />
      </Screen>
    );
  }
  return (
    <Screen>
      <Title sub={`If ${email} has an account, a code is on its way. It's valid for 15 minutes.`}>Check your email</Title>
      <Field label="6-digit code" value={code} onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" autoComplete="one-time-code" maxLength={6} />
      <Field label={`New password (at least ${PASSWORD_MIN} characters)`} value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" />
      <ErrorText>{error}</ErrorText>
      <Button title="Set new password" onPress={reset} loading={busy} disabled={code.length !== 6 || !password} />
      <Button title="Send a new code" variant="ghost" onPress={sendCode} disabled={busy} />
      <Muted style={{ textAlign: 'center' }}>Resetting signs you out on every other phone.</Muted>
    </Screen>
  );
}
