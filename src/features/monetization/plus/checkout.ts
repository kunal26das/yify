import {SITE_ORIGIN} from '@/core/config/app';
import {safeExternalUrl} from '@/core/platform/externalUrl';
import type {PaywallPlacement} from '../public/types';

export function checkoutUrl(origin: string, placement: PaywallPlacement): string | null {
  try {
    const url = new URL('/plus', origin === '' ? SITE_ORIGIN : origin);
    url.searchParams.set('source', placement);
    return safeExternalUrl(url.toString()) ?? null;
  } catch {
    return null;
  }
}
