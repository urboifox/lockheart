import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { ComponentProps } from 'react';
import { colors } from '../lib/theme';

export type IconName = ComponentProps<typeof Ionicons>['name'] | 'eraser' | 'chevron-double-down';

/** One icon set for the whole app (Ionicons), plus the few it lacks. */
export function Icon({ name, size = 22, color = colors.ink }: { name: IconName; size?: number; color?: string }) {
  if (name === 'eraser' || name === 'chevron-double-down') return <MaterialCommunityIcons name={name} size={size} color={color} />;
  return <Ionicons name={name} size={size} color={color} />;
}
