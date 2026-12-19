import { StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, pinkCaret, radius, space } from '../lib/theme';
import { styles } from './ui';

export const CODE_LENGTH = 6;

/** For the 6 digits from an email. Pasting the whole line works too. */
export function CodeField({
  value,
  onChange,
  onDone,
}: {
  value: string;
  onChange: (code: string) => void;
  onDone?: (code: string) => void;
}) {
  return (
    <View style={{ marginBottom: space(4) }}>
      <Text style={styles.label}>Code from the email</Text>
      <TextInput
        {...pinkCaret}
        value={value}
        onChangeText={(text) => {
          const code = text.replace(/\D/g, '').slice(0, CODE_LENGTH);
          onChange(code);
          if (code.length === CODE_LENGTH && code !== value) onDone?.(code);
        }}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        autoFocus
        style={s.input}
      />
    </View>
  );
}

const s = StyleSheet.create({
  input: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    paddingVertical: 12,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 8,
    textAlign: 'center',
    color: colors.ink,
  },
});
