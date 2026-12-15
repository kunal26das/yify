import type {ViewStyle} from 'react-native';
import {useWindowClass} from '@/core/ui/layout/useWindowClass';
import {useTheme} from '@/core/ui/theme/useTheme';

export function useGutterStyle(): ViewStyle {
  const theme = useTheme();
  const gutter = theme.layout.gutter[useWindowClass() ?? 'compact'];
  return {paddingLeft: gutter, paddingRight: gutter};
}
