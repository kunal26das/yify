import {openUrl} from '@/core/platform/openUrl';

export interface LinkProps {
  href?: string;
  onPress?: () => void;
}

export function linkProps(url: string, options: {external?: boolean; onOpen?: () => void} = {}): LinkProps {
  return {
    onPress: () => {
      options.onOpen?.();
      void openUrl(url, {external: options.external === true});
    },
  };
}
