import { requireNativeView, requireOptionalNativeModule } from 'expo';
import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

/** A finger: its id, half its width, half its length (in dp) and the direction it lies in, if the phone knows. */
export type PressedShape = [id: number, minor: number, major: number, angle: number | null];
type Props = { style?: StyleProp<ViewStyle>; onShape: (e: { nativeEvent: { fingers: PressedShape[] } }) => void; children: ReactNode };

// Optional: builds from before it exists get this code too, over the air. There every finger is a fingertip.
const Native = requireOptionalNativeModule('TouchShape') ? requireNativeView<Props>('TouchShape') : null;

/** Says how much of each finger lies on the screen, on phones that measure it. */
export function TouchShape({ onShape, ...rest }: Props) {
  return Native ? <Native onShape={onShape} {...rest} /> : <View {...rest} />;
}
