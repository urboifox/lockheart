import { PASSWORD_MIN } from '@lockheart/shared';
import { useState } from 'react';
import { Button, ErrorText, Field, Muted, Screen, Title } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';

export default function SignUp() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (password.length < PASSWORD_MIN) return setError(`Password must be at least ${PASSWORD_MIN} characters.`);
    setBusy(true);
    setError(null);
    try {
      await signIn(await api.signup(email, password, name.trim() || undefined));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Title sub="Just an email and a password. Your email is only used to reset your password.">Create account</Title>
      <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" />
      <Field label={`Password (at least ${PASSWORD_MIN} characters)`} value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" />
      <Field label="Name your partner sees (optional)" value={name} onChangeText={setName} maxLength={40} autoCapitalize="words" />
      <ErrorText>{error}</ErrorText>
      <Button title="Create account" onPress={submit} loading={busy} disabled={!email || !password} />
      <Muted style={{ marginTop: 12, textAlign: 'center' }}>No phone number, no real name needed.</Muted>
    </Screen>
  );
}
