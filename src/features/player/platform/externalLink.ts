import {openUrl} from '@/core/platform/openUrl';

export interface ExternalLinkProps {
  href?: string;
  onPress?: () => void;
}

export interface ExternalLinkOptions {
  external?: boolean;
  onOpen?: () => void;
}

export function externalLinkProps(url: string, options: ExternalLinkOptions = {}): ExternalLinkProps {
  return {
    onPress: () => {
      options.onOpen?.();
      void openUrl(url, {external: options.external});
    },
  };
}
