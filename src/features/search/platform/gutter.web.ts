import type {ViewStyle} from 'react-native';
import {WEB_GUTTER, webStyle} from '@/core/ui/layout/webStyle';

const GUTTER = webStyle({paddingLeft: WEB_GUTTER, paddingRight: WEB_GUTTER});

export function useGutterStyle(): ViewStyle {
  return GUTTER;
}
