import { MESSAGE_MAX } from '@lockheart/shared';
import { useImperativeHandle, useRef, useState, type ComponentRef, type Ref } from 'react';
import { Keyboard, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, pinkCaret, space, TAB_BAR_SPACE } from '../lib/theme';
import { useKeyboardOpen } from '../lib/use-keyboard-open';
import { Icon } from './Icon';

export type ComposerHandle = { text: () => string; setText: (text: string) => void; openKeyboard: () => void };

type Props = {
  ref: Ref<ComposerHandle>;
  busy: boolean;
  onSend: (text: string) => void;
  onPhoto: () => void;
  onType: (typing: boolean) => void;
};

/** Where you write. It keeps its own text, so a letter only redraws this and not the whole chat. */
export function Composer({ ref, busy, onSend, onPhoto, onType }: Props) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardOpen();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [text, setText] = useState('');
  const ready = !!text.trim() && !busy;

  useImperativeHandle(
    ref,
    () => ({
      text: () => text,
      setText,
      openKeyboard: () => {
        // After going back the box still has the focus but no keyboard, and focusing it again does nothing.
        if (input.current?.isFocused() && !Keyboard.isVisible()) input.current.blur();
        setTimeout(() => input.current?.focus(), 50);
      },
    }),
    [text],
  );

  return (
    <View style={[s.composer, { paddingBottom: keyboard ? space(2) : insets.bottom + TAB_BAR_SPACE + space(2) }]}>
      <Pressable
        onPress={onPhoto}
        style={({ pressed }) => [s.photoButton, { opacity: pressed ? 0.6 : 1 }]}
        accessibilityLabel="Send a photo"
      >
        <Icon name="image-outline" size={24} color={colors.rose} />
      </Pressable>
      <TextInput
        {...pinkCaret}
        ref={input}
        value={text}
        onChangeText={(next) => {
          setText(next);
          onType(!!next.trim());
        }}
        multiline
        maxLength={MESSAGE_MAX}
        placeholder="Message"
        placeholderTextColor={colors.muted}
        style={s.input}
      />
      <Pressable onPress={() => onSend(text.trim())} disabled={!ready} accessibilityLabel="Send" style={[s.send, !ready && s.sendOff]}>
        <Icon name="arrow-up" size={24} color={colors.white} />
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: space(2), paddingHorizontal: space(4), paddingTop: space(2) },
  photoButton: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' },
  input: {
    flex: 1,
    minHeight: 46,
    maxHeight: 130,
    borderRadius: 23,
    paddingHorizontal: space(4.5),
    // Room for one line of Arabic too, so the first letter never changes the height.
    paddingVertical: 6,
    textAlignVertical: 'center',
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  send: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.rose, alignItems: 'center', justifyContent: 'center' },
  sendOff: { opacity: 0.35 },
});
