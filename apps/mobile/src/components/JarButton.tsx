import { JAR_SIZE } from '@lockheart/shared';
import { Canvas, Group, Path, RoundedRect, Skia } from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { HEART } from '../lib/hearts';
import { colors, shadow } from '../lib/theme';

const W = 24;
const H = 28;
const GLASS = Skia.Path.MakeFromSVGString(
  'M6 7.5C6 9.500 3 10 3 13.500V21.500C3 24.500 5 26.500 8 26.500H16C19 26.500 21 24.500 21 21.500V13.500C21 10 18 9.500 18 7.500Z',
)!;
const TOP = 10;
const BOTTOM = 26.5;

/** The love jar, as full as it really is. Full, it wears a heart. */
export function JarButton({ hearts, onPress }: { hearts: number; onPress: () => void }) {
  const full = hearts >= JAR_SIZE;
  const liquid = useMemo(() => {
    const y = BOTTOM - (BOTTOM - TOP) * Math.min(1, hearts / JAR_SIZE);
    return Skia.Path.MakeFromSVGString(`M0 ${y}Q6 ${y - 1.6} 12 ${y}T24 ${y}V28H0Z`)!;
  }, [hearts]);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={full ? 'Love jar, it’s full' : `Love jar, ${hearts} of ${JAR_SIZE} hearts`}
      style={({ pressed }) => [s.button, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Canvas style={{ width: W, height: H }} pointerEvents="none">
        {hearts > 0 ? (
          <Group clip={GLASS}>
            <Path path={liquid} color="#F48DA4" />
          </Group>
        ) : null}
        <Path path={GLASS} style="stroke" strokeWidth={1.9} strokeJoin="round" color={colors.ink} />
        <RoundedRect x={5} y={2.5} width={14} height={4.6} r={1.8} color={colors.rose} />
      </Canvas>
      {full ? (
        <View style={s.badge}>
          <Canvas style={{ width: 12, height: 12 }} pointerEvents="none">
            <Group transform={[{ scale: 0.55 }, { translateX: 11 - HEART.cx }, { translateY: 11 - HEART.cy }]}>
              <Path path={HEART.path} color={colors.white} />
            </Group>
          </Canvas>
        </View>
      ) : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  button: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
    ...shadow.card,
  },
  badge: {
    position: 'absolute',
    top: -3,
    right: -3,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.rose,
    borderWidth: 2,
    borderColor: colors.cream,
  },
});
