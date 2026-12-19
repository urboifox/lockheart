import { PASSWORD_MIN } from '@lockheart/shared';
import { useState } from 'react';
import { Button, ErrorText, Field, Muted, Screen, Title } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';

export default function SignUp() {
  const { signIn } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (password.length < PASSWORD_MIN) return setError(`Password must be at least ${PASSWORD_MIN} characters.`);
    setBusy(true);
    setError(null);
    try {
      await signIn(await api.signup({ username, password, displayName: name.trim() || undefined, email: email.trim() || undefined }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Title sub="Just a username and a password.">Create account</Title>
      <Field
        label="Username (letters, numbers, . and _)"
        value={username}
        onChangeText={setUsername}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username-new"
        maxLength={30}
      />
      <Field
        label={`Password (at least ${PASSWORD_MIN} characters)`}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
      />
      <Field label="Name your partner sees (optional)" value={name} onChangeText={setName} maxLength={40} autoCapitalize="words" />
      <Field
        label="Email (optional)"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        maxLength={254}
      />
      <ErrorText>{error}</ErrorText>
      <Button title="Create account" onPress={submit} loading={busy} disabled={!username || !password} />
      <Muted style={{ marginTop: 12, textAlign: 'center' }}>
        The email is only for getting back in if you forget your password. You can also add one later in Settings.
      </Muted>
    </Screen>
  );
}
