import { Canvas, Group, Paragraph } from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { setWords, TEXT_SIZE, type Words as Set } from '../lib/drawing';

const Drawn = ({ words }: { words: Set }) => (
  <Group transform={[{ translateX: -words.width / 2 }, { translateY: -words.height / 2 }]}>
    {words.border ? <Paragraph paragraph={words.border} x={0} y={0} width={words.width} /> : null}
    <Paragraph paragraph={words.letters} x={0} y={0} width={words.width} />
  </Group>
);

/** A line of text on a picture, around the middle of where it's put. The same as in the sent one. */
export function Line({ text, color, border }: { text: string; color: string; border: boolean }) {
  const words = useMemo(() => setWords(text, color, border), [text, color, border]);
  return <Drawn words={words} />;
}

/** For the letters of that field. Not `transparent`: Android takes that for "no color" and writes in black. */
export const UNSEEN = '#FFFFFF01';

/** The same line in the middle of its parent, while you write it. The text field on top only shows the cursor. */
export function Words({ text, color, border, size = TEXT_SIZE }: { text: string; color: string; border: boolean; size?: number }) {
  const words = useMemo(() => setWords(text, color, border, size), [text, color, border, size]);
  // Room for the border, and for letters that reach out of their line.
  const width = words.width + size;
  const height = words.height + size;
  return (
    <View style={[StyleSheet.absoluteFill, s.middle]} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <Canvas style={{ width, height }}>
        <Group transform={[{ translateX: width / 2 }, { translateY: height / 2 }]}>
          <Drawn words={words} />
        </Group>
      </Canvas>
    </View>
  );
}

const s = StyleSheet.create({ middle: { alignItems: 'center', justifyContent: 'center' } });
