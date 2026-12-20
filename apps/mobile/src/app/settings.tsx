import Constants from 'expo-constants';
import { router, useFocusEffect } from 'expo-router';
import * as Updates from 'expo-updates';
import { useCallback, useState, type ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useBackgroundHelp, useBatteryUnrestricted } from '../components/BatteryNote';
import { useDialog } from '../components/Dialog';
import { Icon, type IconName } from '../components/Icon';
import { Button, Field, Muted, Screen } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { API_URL } from '../lib/config';
import { useKeys } from '../lib/keys-state';
import { setTestLockScreen } from '../lib/lock-test';
import { isLockScreenAvailable, syncLatestDrawing } from '../lib/lockscreen';
import { getAutoLockScreen, setAutoLockScreen } from '../lib/prefs';
import { colors, radius, shadow, space } from '../lib/theme';
import { toast } from '../lib/toast';
import { useCouple } from '../lib/use-couple';
import { refreshWidget } from '../lib/widget';
import { formatDate } from '../lib/widget-data';
import { Press } from '../components/Press';

/** When the running over-the-air update was published; null when running what came with the build. */
const UPDATED_AT =
  !Updates.isEmbeddedLaunch && Updates.createdAt
    ? Updates.createdAt.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : null;

const ENCRYPTION = {
  ready: 'On. Only your two phones can read your chat',
  none: 'Off. Lock your chat so only you two can read it',
  off: 'Off until you both have the newest app',
  need_key: 'This phone needs your key',
  partner_needs_key: 'Your partner’s phone needs your key',
  cheating: 'Something’s wrong. Tap to check',
  unknown: 'Checking…',
};

export default function Settings() {
  const keys = useKeys();
  const { me, signOut, setMe } = useAuth();
  const { couple, reload } = useCouple();
  const dialog = useDialog();
  const unrestricted = useBatteryUnrestricted();
  const backgroundHelp = useBackgroundHelp();
  const paired = !!me?.paired;

  const [date, setDate] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [savingCountdown, setSavingCountdown] = useState(false);
  const [name, setName] = useState(me?.displayName ?? '');
  const [auto, setAuto] = useState(true);
  const [testing, setTesting] = useState(false);
  const [deleting, setDeleting] = useState<null | 'ask' | 'busy'>(null);
  const [password, setPassword] = useState('');

  // Copy the saved countdown into the form whenever fresh couple data arrives
  // (state adjusted during render instead of in an effect).
  const [syncedCouple, setSyncedCouple] = useState(couple);
  if (couple && couple !== syncedCouple) {
    setSyncedCouple(couple);
    setDate(couple.countdown.date);
    setLabel(couple.countdown.label ?? '');
  }

  useFocusEffect(
    useCallback(() => {
      void getAutoLockScreen().then(setAuto);
    }, []),
  );

  const saveTogether = async (iso: string | null) => {
    try {
      await api.setTogether({ date: iso });
      await refreshWidget(await reload());
      toast(iso ? 'Saved' : 'Removed');
    } catch (err) {
      toast(`Couldn’t save. ${errorMessage(err)}`, true);
    }
  };

  const saveCountdown = async (nextDate = date) => {
    setSavingCountdown(true);
    try {
      await api.setCountdown({ date: nextDate, label: label.trim() || null });
      await refreshWidget(await reload());
      toast(nextDate ? 'Countdown saved' : 'Countdown removed');
    } catch (err) {
      toast(`Couldn’t save. ${errorMessage(err)}`, true);
    } finally {
      setSavingCountdown(false);
    }
  };

  const saveName = async () => {
    try {
      setMe(await api.updateMe(name.trim() || null));
      void refreshWidget();
      toast('Name saved');
    } catch (err) {
      toast(`Couldn’t save. ${errorMessage(err)}`, true);
    }
  };

  const testLock = async () => {
    setTesting(true);
    try {
      await setTestLockScreen();
      toast('Test image set. Lock your phone to see it.', true);
    } catch (err) {
      toast(`Lock screen test failed. ${errorMessage(err)}`, true);
    } finally {
      setTesting(false);
    }
  };

  const leave = async () => {
    const ok = await dialog.confirm({
      title: 'Unpair?',
      message: 'You’ll stop receiving each other’s drawings. History stays with your partner.',
      confirmLabel: 'Unpair',
      destructive: true,
    });
    if (!ok) return;
    try {
      setMe(await api.pairLeave());
      await refreshWidget();
    } catch (err) {
      toast(`Couldn’t unpair. ${errorMessage(err)}`, true);
    }
  };

  const confirmSignOut = async () => {
    if (
      await dialog.confirm({
        title: 'Sign out?',
        message: keys.sealed
          ? 'This phone forgets your key. To read your chat again you’ll need your partner’s phone or your recovery code.'
          : undefined,
        confirmLabel: 'Sign out',
      })
    )
      await signOut();
  };

  const deleteAccount = async () => {
    const ok = await dialog.confirm({
      title: 'Delete your account?',
      message: 'This permanently deletes your account and every drawing you sent. It can’t be undone.',
      confirmLabel: 'Delete forever',
      destructive: true,
    });
    if (!ok) return;
    setDeleting('busy');
    try {
      await api.deleteAccount(password);
      toast('Your account was deleted');
      await signOut();
    } catch (err) {
      toast(errorMessage(err), true);
      setDeleting('ask');
    }
  };

  const together = couple?.togetherSince ?? null;

  return (
    <Screen>
      {paired && (
        <Section i={0} title="Our dates">
          <Row
            icon="heart"
            title="Together since"
            value={together ? formatDate(together) : 'Add the day it all started'}
            onPress={async () => {
              const iso = await dialog.pickDate({
                title: 'Together since',
                value: together,
                maxToday: true,
              });
              if (iso) void saveTogether(iso);
            }}
            onClear={together ? () => void saveTogether(null) : undefined}
          />
          <View style={s.divider} />
          <Row
            icon="calendar"
            title="Countdown"
            value={date ? formatDate(date) : 'Next date, or the wedding'}
            onPress={async () => {
              const iso = await dialog.pickDate({
                title: 'Countdown to',
                value: date,
              });
              if (iso) setDate(iso);
            }}
            onClear={date ? () => (setDate(null), void saveCountdown(null)) : undefined}
          />
          {date ? (
            <View style={{ marginTop: space(3) }}>
              <Field label="What is it?" placeholder="our wedding" value={label} onChangeText={setLabel} maxLength={40} />
              <Button title="Save countdown" onPress={() => void saveCountdown()} loading={savingCountdown} />
            </View>
          ) : null}
        </Section>
      )}

      <Section i={1} title="Lock screen">
        <View style={s.switchRow}>
          <View style={s.rowIcon}>
            <Icon name="phone-portrait-outline" size={18} color={colors.rose} />
          </View>
          <Text style={[s.rowTitle, { flex: 1 }]}>Put new drawings on my lock screen</Text>
          <Switch
            value={auto}
            onValueChange={async (v) => {
              setAuto(v);
              await setAutoLockScreen(v);
              if (v) void syncLatestDrawing().catch(() => {});
            }}
            trackColor={{ true: colors.roseSoft, false: colors.line }}
            thumbColor={auto ? colors.rose : colors.white}
          />
        </View>
        <Button
          title="Try it with a sample image"
          icon="sparkles-outline"
          variant="secondary"
          onPress={testLock}
          loading={testing}
          disabled={!isLockScreenAvailable}
        />
        {!isLockScreenAvailable && <Muted>The lock screen module isn’t in this build. Rebuild the app.</Muted>}
        {unrestricted != null && (
          <>
            <View style={s.divider} />
            <Row
              icon="battery-charging-outline"
              title="Background"
              value={unrestricted ? 'Unrestricted, drawings arrive while closed' : 'Limited by your phone, drawings may arrive late'}
              onPress={() => void Linking.openSettings()}
              onInfo={
                unrestricted
                  ? undefined
                  : () =>
                      void backgroundHelp(
                        'Your phone limits Lockheart to save battery, so drawings may only show up when you open the app.',
                      )
              }
            />
          </>
        )}
      </Section>

      <Section i={2} title="You">
        <Field label="Name your partner sees" value={name} onChangeText={setName} maxLength={40} onSubmitEditing={saveName} />
        <Button title="Save name" variant="secondary" onPress={saveName} />
        {paired ? (
          <>
            <View style={s.divider} />
            <Row
              icon={keys.status === 'ready' ? 'lock-closed-outline' : 'lock-open-outline'}
              title="Encryption"
              value={ENCRYPTION[keys.status]}
              onPress={() => router.push('/keys')}
            />
          </>
        ) : null}
        <View style={s.divider} />
        <Row
          icon={me?.email ? 'mail-outline' : 'mail-unread-outline'}
          title="Email"
          value={
            me?.emailPending
              ? `Type the code we sent to ${me.emailPending}`
              : (me?.email ?? 'Add one, so you can get back in if you forget your password')
          }
          onPress={() => router.push('/settings-email')}
        />
        <Muted style={{ marginTop: space(2) }}>
          Signed in as @{me?.username}
          {couple?.partner ? `  ·  paired with ${couple.partner.displayName ?? '@' + couple.partner.username}` : ''}
        </Muted>
      </Section>

      <Animated.View entering={FadeInDown.delay(240).duration(400)}>
        {paired && <Button title="Unpair" icon="heart-dislike-outline" variant="danger" onPress={leave} />}
        <Button title="Sign out" icon="log-out-outline" variant="ghost" onPress={confirmSignOut} />
        {deleting ? (
          <View style={[s.section, { marginTop: space(4) }]}>
            <Text style={s.sectionTitle}>Delete account</Text>
            <Muted>Type your password to permanently delete your account and everything you sent.</Muted>
            <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
            <Button title="Delete my account" variant="danger" onPress={deleteAccount} loading={deleting === 'busy'} disabled={!password} />
            <Button title="Cancel" variant="ghost" onPress={() => (setDeleting(null), setPassword(''))} />
          </View>
        ) : (
          <Button title="Delete account" variant="ghost" onPress={() => setDeleting('ask')} style={{ opacity: 0.7 }} />
        )}
        <View style={s.footer}>
          <Icon name="heart" size={16} color={colors.roseSoft} />
          <Text style={s.footerText}>Lockheart · version {Constants.expoConfig?.version ?? ''}</Text>
          {UPDATED_AT ? <Text style={s.footerText}>Updated {UPDATED_AT}</Text> : null}
          <Pressable onPress={() => void Linking.openURL(`${API_URL}/privacy`)} hitSlop={8}>
            {({ pressed }) => <Text style={[s.footerLink, pressed && { opacity: 0.6 }]}>Privacy policy</Text>}
          </Pressable>
        </View>
      </Animated.View>
    </Screen>
  );
}

function Section({ title, children, i }: { title: string; children: ReactNode; i: number }) {
  return (
    <Animated.View entering={FadeInDown.delay(i * 70).duration(400)} style={s.section}>
      <Text style={s.sectionTitle}>{title}</Text>
      {children}
    </Animated.View>
  );
}

function Row({
  icon,
  title,
  value,
  onPress,
  onClear,
  onInfo,
}: {
  icon: IconName;
  title: string;
  value: string;
  onPress: () => void;
  onClear?: () => void;
  /** Shows an "i" that explains the row instead of the arrow. */
  onInfo?: () => void;
}) {
  return (
    <Press onPress={onPress} style={s.row}>
      <View style={s.rowIcon}>
        <Icon name={icon} size={18} color={colors.rose} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.rowTitle}>{title}</Text>
        <Text style={s.rowValue}>{value}</Text>
      </View>
      {onClear ? (
        <Pressable onPress={onClear} hitSlop={10} accessibilityLabel={`Remove ${title}`}>
          <Icon name="close-circle" size={22} color={colors.line} />
        </Pressable>
      ) : onInfo ? (
        <Pressable onPress={onInfo} hitSlop={12} accessibilityLabel={`How to fix ${title}`}>
          <Icon name="information-circle-outline" size={24} color={colors.roseDark} />
        </Pressable>
      ) : (
        <Icon name="chevron-forward" size={18} color={colors.muted} />
      )}
    </Press>
  );
}

const s = StyleSheet.create({
  section: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: space(4),
    marginBottom: space(4),
    gap: space(2),
    ...shadow.card,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: space(1),
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(3),
    paddingVertical: space(1.5),
    // Room for the ripple around the words.
    marginHorizontal: -space(2),
    paddingHorizontal: space(2),
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.blush,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: { fontSize: 16, fontWeight: '700', color: colors.ink },
  rowValue: { fontSize: 14, color: colors.muted, marginTop: 1 },
  divider: {
    height: 1,
    backgroundColor: colors.blush,
    marginVertical: space(1),
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(3),
    marginBottom: space(1),
  },
  footer: { alignItems: 'center', gap: 4, marginTop: space(5) },
  footerText: { fontSize: 12, color: colors.muted },
  footerLink: { fontSize: 12, fontWeight: '700', color: colors.roseDark },
});
