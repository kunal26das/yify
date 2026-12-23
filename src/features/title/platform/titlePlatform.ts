import {openUrl} from '@/core/platform/openUrl';

export interface ExternalLinkProps {
  href?: string;
  onPress?: () => void;
}

export const BAR_HIDDEN_WHEN_EXPANDED = false;
export const CAN_COPY_LINK = false;
export const REPLACES_NON_CANONICAL_URL = false;

export function externalLinkProps(url: string, onOpen?: () => void): ExternalLinkProps {
  return {
    onPress: () => {
      onOpen?.();
      void openUrl(url);
    },
  };
}

export async function copyLink(_url: string): Promise<boolean> {
  return false;
}
