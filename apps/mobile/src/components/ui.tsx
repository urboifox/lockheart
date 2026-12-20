import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, pinkCaret, radius, shadow, space, TAB_BAR_SPACE } from '../lib/theme';
import { Icon, type IconName } from './Icon';
import { Press } from './Press';

/** `tabs`: leave room for the floating tab bar, and for the fade above it. */
export function Screen({ children, scroll = true, tabs }: { children: ReactNode; scroll?: boolean; tabs?: boolean }) {
  const room = tabs ? { paddingBottom: TAB_BAR_SPACE + space(10) } : null;
  const content = scroll ? (
    <ScrollView contentContainerStyle={[styles.scroll, room]} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.scroll, room, { flex: 1 }]}>{children}</View>
  );
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="height">
        {content}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Title({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <View style={{ marginBottom: space(6) }}>
      <Text style={styles.title}>{children}</Text>
      {sub ? <Text style={styles.sub}>{sub}</Text> : null}
    </View>
  );
}

type ButtonProps = {
  title: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
  big?: boolean;
  /** For a button you keep pressed: true when the finger goes down, false when it lifts. */
  onHold?: (down: boolean) => void;
  /** Drawn inside the button, under its text. */
  behind?: ReactNode;
};

export function Button({ title, onPress, variant = 'primary', icon, loading, disabled, style, big, onHold, behind }: ButtonProps) {
  const isDisabled = disabled || loading;
  const bg =
    variant === 'primary' ? colors.rose : variant === 'secondary' ? colors.blush : variant === 'danger' ? colors.dangerSoft : 'transparent';
  const fg = variant === 'primary' ? colors.white : variant === 'danger' ? colors.danger : colors.roseDark;
  return (
    <Press
      accessibilityRole="button"
      ripple={variant === 'primary' ? 'white' : variant === 'danger' ? 'red' : 'pink'}
      onPress={onPress}
      onPressIn={onHold ? () => onHold(true) : undefined}
      onPressOut={onHold ? () => onHold(false) : undefined}
      pressRetentionOffset={onHold ? 120 : undefined}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.button,
        big && styles.buttonBig,
        variant === 'primary' && shadow.float,
        { backgroundColor: bg, opacity: isDisabled ? 0.5 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
        style,
      ]}
    >
      {behind ? <View style={styles.buttonBehind}>{behind}</View> : null}
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={styles.buttonRow}>
          {icon ? <Icon name={icon} size={big ? 24 : 20} color={fg} /> : null}
          <Text style={[styles.buttonText, big && { fontSize: 18 }, { color: fg }]}>{title}</Text>
        </View>
      )}
    </Press>
  );
}

/** Round icon-only button (header actions, toolbars). */
export function IconButton({
  icon,
  onPress,
  label,
  disabled,
  tone = 'light',
  size = 46,
}: {
  icon: IconName;
  onPress: () => void;
  label: string;
  disabled?: boolean;
  tone?: 'light' | 'blush' | 'glass';
  size?: number;
}) {
  const bg = tone === 'blush' ? colors.blush : tone === 'glass' ? 'rgba(255,255,255,0.92)' : colors.white;
  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}

      hitSlop={6}
      style={({ pressed }) => [
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          overflow: 'hidden',
          backgroundColor: bg,
          alignItems: 'center',
          justifyContent: 'center',
        },
        tone !== 'blush' && shadow.card,
        { opacity: disabled ? 0.35 : 1, transform: [{ scale: pressed ? 0.92 : 1 }] },
      ]}
    >
      <Icon name={icon} size={Math.round(size * 0.48)} color={colors.ink} />
    </Press>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ marginBottom: space(4) }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        {...pinkCaret}
        placeholderTextColor={colors.muted}
        style={styles.input}
        // Password fields: never auto-capitalize or auto-correct what's typed.
        {...(props.secureTextEntry ? { autoCapitalize: 'none' as const, autoCorrect: false, spellCheck: false } : null)}
        {...props}
      />
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <Text style={styles.error}>{children}</Text>;
}

export function Muted({ children, style }: { children: ReactNode; style?: object }) {
  return <Text style={[styles.muted, style]}>{children}</Text>;
}

export function Center({ children }: { children?: ReactNode }) {
  return <View style={styles.center}>{children ?? <ActivityIndicator color={colors.rose} size="large" />}</View>;
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  scroll: { padding: space(6), flexGrow: 1 },
  title: { fontSize: 30, fontWeight: '800', color: colors.ink },
  sub: { fontSize: 16, color: colors.muted, marginTop: space(2), lineHeight: 22 },
  button: {
    overflow: 'hidden',
    minHeight: 52,
    borderRadius: radius.pill,
    paddingHorizontal: space(6),
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: space(1.5),
  },
  buttonBig: { minHeight: 64 },
  buttonBehind: { ...StyleSheet.absoluteFill, borderRadius: 999, overflow: 'hidden' },
  buttonRow: { flexDirection: 'row', alignItems: 'center', gap: space(2.5) },
  buttonText: { fontSize: 17, fontWeight: '700' },
  card: { backgroundColor: colors.white, borderRadius: radius.lg, padding: space(4), ...shadow.card },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink, marginBottom: space(1.5) },
  input: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    paddingHorizontal: space(4),
    paddingVertical: space(3),
    fontSize: 17,
    color: colors.ink,
  },
  error: { color: colors.danger, fontSize: 15, marginVertical: space(2) },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream },
});
