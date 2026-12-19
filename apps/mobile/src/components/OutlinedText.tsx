import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';

const STEPS = Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6);

/** Only the border of a line of text: copies of it shifted in a small circle. Put the text itself on top. */
export function TextBorder({ text, color, width, style }: { text: string; color: string; width: number; style: StyleProp<TextStyle> }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      {STEPS.map((a) => (
        <Text
          key={a}
          numberOfLines={1}
          style={[style, s.copy, { color, transform: [{ translateX: Math.cos(a) * width }, { translateY: Math.sin(a) * width }] }]}
        >
          {text}
        </Text>
      ))}
    </View>
  );
}

const s = StyleSheet.create({ copy: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 } });
