import { useCallback, useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useDialog } from '../components/Dialog';
import { Icon, type IconName } from '../components/Icon';
import { Button, ErrorText, Field, Muted, Screen, Title } from '../components/ui';
import { errorMessage, keyServer } from '../lib/api';
import { useAuth } from '../lib/auth';
import { KeyTrouble } from '../lib/crypt/couple-keys';
import { coupleKeys } from '../lib/crypt/vault';
import { moveOldChat, recoverySaved, refreshKeys, useKeys } from '../lib/keys-state';
import { colors, radius, shadow, space } from '../lib/theme';
import { toast } from '../lib/toast';

const ASK_MS = 1500;

const trouble = (err: unknown) => {
  if (!(err instanceof KeyTrouble)) return errorMessage(err);
  return {
    cheating: 'Something doesn’t add up, so nothing was shared. Check your connection and start again.',
    wrong_code: 'That’s not the code. Check every letter and number.',
    need_key: 'The key changed in the meantime. Start again.',
    not_ready: 'Wait until both phones show the digits.',
  }[err.why];
};

/** Everything about the key you two share: getting it on both phones, the recovery code, and locking what's from before. */
export default function Keys() {
  const keys = useKeys();
  const name = keys.partner ?? 'Your partner';
  const [other, setOther] = useState<'recovery' | null>(null);

  useEffect(() => void refreshKeys(), []);

  // It stood in the way of everything else: on you go.
  const done = keys.status === 'ready' && keys.saved;
  useEffect(() => {
    if (done && !router.canGoBack()) router.replace('/');
  }, [done]);

  if (keys.status === 'unknown')
    return (
      <Screen>
        <View style={s.middle}>
          <ActivityIndicator color={colors.rose} size="large" />
        </View>
      </Screen>
    );
  if (keys.status === 'off')
    return (
      <Screen>
        <Head
          icon="lock-open-outline"
          title="Not locked yet"
          sub={`${name} needs the newest Lockheart first. Once you both have it, you can lock your chat here.`}
        />
      </Screen>
    );
  if (keys.status === 'cheating')
    return (
      <Screen>
        <Head
          icon="alert-circle-outline"
          title="Something’s wrong"
          sub="The server sent a key that isn’t yours. Nothing was shared. Don’t send anything private until this is gone."
        />
        <Button title="Check again" variant="secondary" onPress={() => void refreshKeys()} />
      </Screen>
    );
  if (keys.status === 'ready') return keys.saved ? <Ready name={name} /> : <SaveCode code={keys.recovery!} />;
  if (other === 'recovery') return <Recover name={name} back={() => setOther(null)} />;
  return <Compare key={keys.status} name={name} useCode={() => setOther('recovery')} />;
}

function Head({ icon, title, sub }: { icon: IconName; title: string; sub: string }) {
  return (
    <Animated.View entering={FadeInDown.duration(350)}>
      <View style={s.badge}>
        <Icon name={icon} size={30} color={colors.rose} />
      </View>
      <Title sub={sub}>{title}</Title>
    </Animated.View>
  );
}

/** Both phones show six digits. If they're the same, nobody sits in between. */
function Compare({ name, useCode }: { name: string; useCode: () => void }) {
  const { signOut } = useAuth();
  const dialog = useDialog();
  const { status, iAsk } = useKeys();
  const [code, setCode] = useState<string | null>(null);
  /** You said they're the same; your partner's phone has to send the key. */
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const newPhone = status === 'need_key';

  useEffect(() => {
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let shown = false;
    const step = async () => {
      try {
        const keys = (await coupleKeys())!;
        if (iAsk && !shown && !(await keyServer.info()).handover) await keys.ask();
        const digits = await keys.code();
        if (over) return;
        if (digits) {
          shown = true;
          setCode(digits);
        }
        setError(null);
      } catch (err) {
        if (!over) setError(trouble(err));
        if (err instanceof KeyTrouble) over = true;
      }
      if (!over && !shown) timer = setTimeout(() => void step(), ASK_MS);
    };
    void step();
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [iAsk, round]);

  // Said yes first: the key comes as soon as your partner says it too.
  useEffect(() => {
    if (!agreed) return;
    const timer = setInterval(() => void refreshKeys(), ASK_MS);
    return () => clearInterval(timer);
  }, [agreed]);

  const again = useCallback(async () => {
    setCode(null);
    setAgreed(false);
    setError(null);
    await keyServer.cancel().catch(() => {});
    setRound((n) => n + 1);
  }, []);

  const same = async () => {
    setBusy(true);
    try {
      const keys = (await coupleKeys())!;
      if (iAsk) {
        await keys.accept();
        setAgreed(true);
      } else await keys.handOver();
      await refreshKeys();
    } catch (err) {
      setError(trouble(err));
      setCode(null);
    } finally {
      setBusy(false);
    }
  };
  const different = async () => {
    await again();
    toast('Nothing was shared. Try it again.');
  };
  const startOver = async () => {
    const ok = await dialog.confirm({
      title: 'Start with a new key?',
      message: `Only if ${name}’s phone and the recovery code are both gone. Everything you sent until now stays locked for good.`,
      confirmLabel: 'Start over',
      destructive: true,
      popup: true,
    });
    if (!ok) return;
    try {
      await (await coupleKeys())!.startOver();
      await refreshKeys();
    } catch (err) {
      setError(trouble(err));
    }
  };

  return (
    <Screen>
      <Head
        icon="lock-closed-outline"
        title={newPhone ? 'Get your chat back' : status === 'partner_needs_key' ? `Let ${name} back in` : 'Only the two of you'}
        sub={
          newPhone
            ? `Your chat is locked, and this phone doesn’t have the key yet. ${name}’s phone can give it to you.`
            : status === 'partner_needs_key'
              ? `${name}’s phone doesn’t have your key. Compare the digits to give it.`
              : 'Your messages, photos, voice and drawings get locked with a key that only your two phones have. Not even we can open them.'
        }
      />
      <View style={s.card}>
        {code ? (
          <Animated.View entering={FadeIn.duration(300)} style={{ alignItems: 'center' }}>
            <Text style={s.digits} accessibilityLabel={code.split('').join(' ')}>
              {code.slice(0, 3)} {code.slice(3)}
            </Text>
            <Muted style={s.center}>
              Does {name}’s phone show the same? Look at both, or call each other. Don’t send them as a message.
            </Muted>
          </Animated.View>
        ) : (
          <View style={{ alignItems: 'center', gap: space(3), paddingVertical: space(3) }}>
            <ActivityIndicator color={colors.rose} />
            <Muted style={s.center}>
              Waiting for {name}.{' '}
              {status === 'partner_needs_key' ? 'They sign in on their phone, and' : 'Both of you open Lockheart on this page, and'} six
              digits show up here.
            </Muted>
          </View>
        )}
      </View>
      <ErrorText>{error}</ErrorText>
      {code && agreed ? (
        <>
          <Button title={`Waiting for ${name} to say yes`} loading />
          <Button title="Start again" variant="ghost" onPress={() => void again()} />
        </>
      ) : code ? (
        <>
          <Button title="They’re the same" icon="checkmark" onPress={() => void same()} loading={busy} />
          <Button title="They’re different" variant="ghost" onPress={() => void different()} disabled={busy} />
        </>
      ) : error ? (
        <Button title="Start again" variant="secondary" onPress={() => void again()} />
      ) : null}
      <View style={{ flex: 1, minHeight: space(6) }} />
      {newPhone ? (
        <>
          <Button title="Use the recovery code" icon="key-outline" variant="secondary" onPress={useCode} />
          <Button title="I have neither" variant="ghost" onPress={() => void startOver()} />
        </>
      ) : null}
      {!router.canGoBack() ? <Button title="Sign out" variant="ghost" onPress={() => void signOut()} /> : null}
    </Screen>
  );
}

function Recover({ name, back }: { name: string; back: () => void }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await (await coupleKeys())!.recover(typed);
      await recoverySaved(typed);
      await refreshKeys();
      toast('Your chat is back');
    } catch (err) {
      setError(trouble(err));
      setBusy(false);
    }
  };
  return (
    <Screen>
      <Head icon="key-outline" title="Recovery code" sub={`The 24 letters and numbers you or ${name} wrote down.`} />
      <Field
        label="Code"
        value={typed}
        onChangeText={(t) => setTyped(grouped(t))}
        autoCapitalize="characters"
        autoCorrect={false}
        autoFocus
        placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
        onSubmitEditing={() => void go()}
      />
      <ErrorText>{error}</ErrorText>
      <Button title="Open my chat" onPress={() => void go()} loading={busy} disabled={typed.replace(/-/g, '').length !== 24} />
      <Button title="Back" variant="ghost" onPress={back} />
    </Screen>
  );
}

const grouped = (text: string) =>
  (
    text
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 24)
      .match(/.{1,4}/g) ?? []
  ).join('-');

function Code({ code }: { code: string }) {
  const parts = code.split('-');
  return (
    <View style={s.card}>
      <Text style={s.code} selectable>
        {parts.slice(0, 3).join('-')}
        {'\n'}
        {parts.slice(3).join('-')}
      </Text>
    </View>
  );
}

/** Right after locking: the code has to end up somewhere that isn't this phone. */
function SaveCode({ code }: { code: string }) {
  return (
    <Screen>
      <Head
        icon="key-outline"
        title="Save your recovery code"
        sub="If both of your phones are ever lost, only this opens your chat again. Nobody can look it up for you, not even us."
      />
      <Code code={code} />
      <Muted style={{ marginVertical: space(3) }}>
        Write it on paper, or keep it in a password manager. Not in this chat. It’s the same code for both of you.
      </Muted>
      <View style={{ flex: 1 }} />
      <Button title="I wrote it down" icon="checkmark" onPress={() => void recoverySaved(code)} />
      {router.canGoBack() ? <Button title="Later" variant="ghost" onPress={() => router.back()} /> : null}
    </Screen>
  );
}

function Ready({ name }: { name: string }) {
  const { readable, recovery, move } = useKeys();
  const dialog = useDialog();
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  const newCode = async () => {
    const ok = await dialog.confirm({
      title: 'Make a new recovery code?',
      message: 'The old one stops working. Do this if somebody else saw it.',
      confirmLabel: 'New code',
      popup: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await (await coupleKeys())!.newRecovery();
      await refreshKeys();
    } catch (err) {
      toast(trouble(err), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Head
        icon="lock-closed"
        title="Locked"
        sub={`Only your phone and ${name}’s can open what you send each other. The server only passes on what it can’t read.`}
      />
      <OldChat name={name} />
      {recovery ? (
        <>
          <Text style={s.label}>Recovery code</Text>
          <Muted style={{ marginBottom: space(2) }}>Opens your chat again if both phones are lost.</Muted>
          {show ? <Code code={recovery} /> : null}
          <Button title={show ? 'Hide it' : 'Show the code'} icon="key-outline" variant="secondary" onPress={() => setShow(!show)} />
          <Button title="Make a new one" variant="ghost" onPress={() => void newCode()} loading={busy} disabled={!!move?.doing} />
        </>
      ) : null}
      <View style={{ flex: 1, minHeight: space(5) }} />
      <Muted>
        The server still sees who you two are, when something is sent and how big it is, your mood, hearts and dates. It needs that to
        deliver things{readable ? '. What you sent before isn’t locked yet' : ''}.
      </Muted>
    </Screen>
  );
}

/** What was sent before: one phone locks it, the other one compares. */
function OldChat({ name }: { name: string }) {
  const { readable, move } = useKeys();
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    // Whatever my partner's phone locked is compared by itself.
    void moveOldChat({ lock: false, stop: () => left.current });
    return () => {
      left.current = true;
    };
  }, []);
  if (move?.doing)
    return (
      <View style={[s.card, s.row]}>
        <ActivityIndicator color={colors.rose} />
        <View style={{ flex: 1 }}>
          <Text style={s.label}>{move.doing === 'locking' ? 'Locking what you sent before' : 'Comparing with the originals'}</Text>
          <Muted>{move.left} left. Keep this page open; it goes on later if you leave.</Muted>
        </View>
      </View>
    );
  if (readable)
    return (
      <View style={s.card}>
        <Text style={s.label}>Your older messages aren’t locked yet</Text>
        <Muted style={{ marginBottom: space(2) }}>
          {move?.error
            ? 'It stopped on the way. Nothing is lost, and it goes on where it was.'
            : 'This takes a few minutes. The originals are kept until you both say so.'}
        </Muted>
        <Button
          title={move?.error ? 'Go on' : 'Lock them too'}
          icon="lock-closed-outline"
          onPress={() => void moveOldChat({ lock: true, stop: () => left.current })}
        />
      </View>
    );
  if (move?.error || move?.left)
    return (
      <View style={s.card}>
        <Muted style={{ marginBottom: space(2) }}>The comparison stopped on the way.</Muted>
        <Button title="Go on" variant="secondary" onPress={() => void moveOldChat({ lock: false, stop: () => left.current })} />
      </View>
    );
  if (move?.forPartner)
    return (
      <View style={[s.card, s.row]}>
        <Icon name="time-outline" size={22} color={colors.rose} />
        <Muted style={{ flex: 1 }}>Everything is locked. {name}’s phone compares it all too, the next time they open the app.</Muted>
      </View>
    );
  return null;
}

const s = StyleSheet.create({
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  badge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.blush,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space(4),
  },
  card: { backgroundColor: colors.white, borderRadius: radius.lg, padding: space(4), marginBottom: space(4), ...shadow.card },
  row: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  center: { textAlign: 'center' },
  digits: {
    fontSize: 46,
    fontWeight: '800',
    letterSpacing: 4,
    color: colors.rose,
    marginVertical: space(3),
    fontVariant: ['tabular-nums'],
  },
  code: {
    fontSize: 21,
    lineHeight: 34,
    fontWeight: '700',
    letterSpacing: 1.5,
    textAlign: 'center',
    color: colors.ink,
    fontFamily: 'monospace',
  },
  label: { fontSize: 16, fontWeight: '700', color: colors.ink, marginBottom: space(1) },
});
