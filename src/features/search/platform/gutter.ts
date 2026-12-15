import type {ViewStyle} from 'react-native';
import {useWindowClass} from '@/core/ui/layout/useWindowClass';
import {useTheme} from '@/core/ui/theme/useTheme';

function useGutter(): number {
  const theme = useTheme();
  return theme.layout.gutter[useWindowClass() ?? 'compact'];
}

export function useGutterStyle(): ViewStyle {
  const gutter = useGutter();
  return {paddingLeft: gutter, paddingRight: gutter};
}

export function useBleedStyle(): ViewStyle {
  const gutter = useGutter();
  return {marginLeft: -gutter, marginRight: -gutter};
}
