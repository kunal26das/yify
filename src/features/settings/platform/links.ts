import {openUrl} from '@/core/platform/openUrl';

export interface LinkProps {
  href?: string;
  onPress?: () => void;
}

export function externalLink(url: string): LinkProps {
  return {
    onPress: () => {
      void openUrl(url);
    },
  };
}
