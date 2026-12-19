import { router } from 'expo-router';
import { useState } from 'react';
import { CODE_LENGTH, CodeField } from '../components/CodeField';
import { useDialog } from '../components/Dialog';
import { SendAgain } from '../components/SendAgain';
import { Button, ErrorText, Field, Muted, Screen, Title } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { toast } from '../lib/toast';

/** Add, confirm, change or remove your email. */
export default function Email() {
  const { me, setMe } = useAuth();
  const dialog = useDialog();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = me?.emailPending;

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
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
  const save = () =>
    run(async () => {
      setCode('');
      setMe(await api.setEmail(email.trim()));
    });
  const verify = (digits: string) =>
    run(async () => {
      setMe(await api.verifyEmail(digits));
      toast('Your email is confirmed');
      router.back();
    });
  const remove = async () => {
    const sure = await dialog.confirm({
      title: 'Remove your email?',
      message: 'Without one, nobody can help you back in if you forget your password.',
      confirmLabel: 'Remove',
      destructive: true,
      popup: true,
    });
    if (sure)
      await run(async () => {
        setMe(await api.removeEmail());
        toast('Removed');
      });
  };

  if (pending) {
    return (
      <Screen>
        <Title sub={`We sent 6 digits to ${pending}. Check your spam folder too.`}>Confirm your email</Title>
        <CodeField value={code} onChange={setCode} onDone={(digits) => void verify(digits)} />
        <ErrorText>{error}</ErrorText>
        <Button title="Confirm" onPress={() => void verify(code)} loading={busy} disabled={code.length !== CODE_LENGTH} />
        <SendAgain send={() => api.setEmail(pending)} />
        <Button
          title={me.email ? `Keep ${me.email}` : 'Use another email'}
          variant="ghost"
          onPress={() =>
            void run(async () => {
              setEmail(pending);
              setCode('');
              setMe(await api.removeEmail());
            })
          }
        />
      </Screen>
    );
  }
  return (
    <Screen>
      <Title
        sub={
          me?.email
            ? `${me.email} is confirmed. You can sign in with it, and get a code there if you forget your password.`
            : 'Only for signing in and getting back in if you forget your password. Your partner doesn’t see it.'
        }
      >
        {me?.email ? 'Your email' : 'Add your email'}
      </Title>
      <Field
        label={me?.email ? 'Change it to' : 'Email'}
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        maxLength={254}
        autoFocus={!me?.email}
        onSubmitEditing={() => void (email.trim() && save())}
      />
      <ErrorText>{error}</ErrorText>
      <Button title="Send me a code" onPress={() => void save()} loading={busy} disabled={!email.trim()} />
      {me?.email ? <Button title="Remove email" variant="ghost" onPress={() => void remove()} /> : null}
      <Muted style={{ marginTop: 12, textAlign: 'center' }}>It counts once you type in the code from the email.</Muted>
    </Screen>
  );
}
