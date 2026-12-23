import type {ExternalLinkProps} from './titlePlatform';

export type {ExternalLinkProps};

export const BAR_HIDDEN_WHEN_EXPANDED = true;
export const CAN_COPY_LINK = true;
export const REPLACES_NON_CANONICAL_URL = true;

export function externalLinkProps(url: string, onOpen?: () => void): ExternalLinkProps {
  return {href: url, onPress: onOpen};
}

export async function copyLink(url: string): Promise<boolean> {
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
  if (clipboard === undefined || typeof clipboard.writeText !== 'function') return false;
  try {
    await clipboard.writeText(url);
    return true;
  } catch {
    return false;
  }
}
