import type {ViewStyle} from 'react-native';
import {WEB_GUTTER, webStyle} from '@/core/ui/layout/webStyle';

const GUTTER = webStyle({paddingLeft: WEB_GUTTER, paddingRight: WEB_GUTTER});
const BLEED = {marginLeft: `calc(-1 * ${WEB_GUTTER})`, marginRight: `calc(-1 * ${WEB_GUTTER})`} as unknown as ViewStyle;

export function useGutterStyle(): ViewStyle {
  return GUTTER;
}

export function useBleedStyle(): ViewStyle {
  return BLEED;
}
