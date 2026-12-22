import {openUrl} from '@/core/platform/openUrl';
import type {LinkProps} from './links';

export type {LinkProps};

export function externalLink(url: string): LinkProps {
  if (!url.startsWith('mailto:')) return {href: url};
  return {
    onPress: () => {
      void openUrl(url);
    },
  };
}
