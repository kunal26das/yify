import type {ViewStyle} from 'react-native';
import {railGutter} from '@/core/ui/components/Rail';
import {useWindowClass} from '@/core/ui/layout/useWindowClass';
import {useTheme} from '@/core/ui/theme/useTheme';

export function useSectionGutter(): ViewStyle {
  const theme = useTheme();
  const windowClass = useWindowClass() ?? 'compact';
  return railGutter(theme.layout.gutter[windowClass]);
}
