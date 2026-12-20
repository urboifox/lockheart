import { Linking, StyleSheet, Text, type TextProps } from 'react-native';
import { findLinks } from '../lib/links';
import { colors } from '../lib/theme';
import { toast } from '../lib/toast';

/** Text whose links open in the browser or their own app. */
export function LinkedText({ children, onLongPress, ...props }: Omit<TextProps, 'children'> & { children: string }) {
  return (
    <Text {...props}>
      {findLinks(children).map(({ text, url }, i) =>
        url ? (
          <Text
            key={i}
            style={s.link}
            onPress={() => Linking.openURL(url).catch(() => toast('Couldn’t open that link'))}
            // The link takes the touch, so holding it has to be passed on.
            onLongPress={onLongPress}
            accessibilityRole="link"
          >
            {text}
          </Text>
        ) : (
          text
        ),
      )}
    </Text>
  );
}

const s = StyleSheet.create({ link: { color: colors.roseDark, textDecorationLine: 'underline' } });
