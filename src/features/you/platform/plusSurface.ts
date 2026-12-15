import {openUrl} from '@/core/platform/openUrl';

export type PlusSurface = 'android' | 'web';

export interface ManageLink {
  href?: string;
  onPress?: () => void;
}

export const PLUS_SURFACE: PlusSurface = 'android';
export const WEB_CHECKOUT = false;

export function manageLink(url: string): ManageLink {
  return {
    onPress: () => {
      void openUrl(url, {external: true});
    },
  };
}
