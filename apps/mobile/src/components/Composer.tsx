import { MESSAGE_MAX } from '@lockheart/shared';
import { useImperativeHandle, useRef, useState, type ComponentRef, type Ref } from 'react';
import { Keyboard, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, pinkCaret, space } from '../lib/theme';
import { canVoice } from '../lib/voice';
import type { Recording } from './VoiceRecorder';
import { useKeyboardOpen } from '../lib/use-keyboard-open';
import { Icon } from './Icon';
import { Press } from './Press';

/** Only in builds that can record (see lib/voice). */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- only in builds that have it, see lib/voice
const VoiceRecorder = canVoice ? (require('./VoiceRecorder') as typeof import('./VoiceRecorder')).VoiceRecorder : null;

export type ComposerHandle = { text: () => string; setText: (text: string) => void; openKeyboard: () => void };

type Props = {
  ref: Ref<ComposerHandle>;
  onSend: (text: string) => void;
  onPhoto: (source: 'library' | 'camera') => void;
  onType: (typing: boolean) => void;
  onVoice: (recording: Recording) => void;
  onRecording: (now: 'on' | 'off' | 'sent') => void;
};

/** Where you write. It keeps its own text, so a letter only redraws this and not the whole chat. */
export function Composer({ ref, onSend, onPhoto, onType, onVoice, onRecording }: Props) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardOpen();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [text, setText] = useState('');
  const ready = !!text.trim();
  const bottom = keyboard ? space(2) : insets.bottom + space(2);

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

  // Photos and camera have no ripple: they open over the app, which would freeze it halfway until you're back.
  return (
    <View style={[s.composer, { paddingBottom: bottom }]}>
      <Pressable
        onPress={() => onPhoto('library')}
        style={({ pressed }) => [s.photoButton, pressed && s.pressed]}
        accessibilityLabel="Send photos"
      >
        <Icon name="images-outline" size={24} color={colors.rose} />
      </Pressable>
      <View style={{ flex: 1 }}>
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
          style={[s.input, !text && s.inputRoom]}
        />
        {/* Gone as soon as you write, like the place it takes. */}
        {text ? null : (
          <Pressable
            onPress={() => onPhoto('camera')}
            style={({ pressed }) => [s.camera, pressed && s.pressed]}
            accessibilityLabel="Take a photo"
          >
            <Icon name="camera-outline" size={24} color={colors.rose} />
          </Pressable>
        )}
      </View>
      {VoiceRecorder && !text ? (
        <VoiceRecorder bottom={bottom} onSend={onVoice} onRecording={onRecording} />
      ) : (
        <Press
          onPress={() => onSend(text.trim())}
          disabled={!ready}
          accessibilityLabel="Send"
          ripple="white"
          style={[s.send, !ready && s.sendOff]}
        >
          <Icon name="arrow-up" size={24} color={colors.white} />
        </Press>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  pressed: { opacity: 0.5 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: space(2), paddingHorizontal: space(4), paddingTop: space(2) },
  photoButton: {
    overflow: 'hidden',
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.blush,
    alignItems: 'center',
    justifyContent: 'center',
  },
  camera: {
    borderRadius: 23,
    overflow: 'hidden',
    position: 'absolute',
    right: 2,
    bottom: 0,
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputRoom: { paddingRight: 48 },
  input: {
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
  send: {
    overflow: 'hidden',
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.rose,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendOff: { opacity: 0.35 },
});
