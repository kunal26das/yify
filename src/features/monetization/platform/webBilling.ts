import {SITE_ORIGIN} from '@/core/config/app';

export const WEB_BILLING_KEY = /^rcb_[A-Za-z0-9_.-]+$/;
export const SANDBOX_PREFIX = 'rcb_sb_';
export const SANDBOX_KEY = /^rcb_sb_[A-Za-z0-9_.-]+$/;
export const PRODUCTION_HOST = new URL(SITE_ORIGIN).hostname;

export interface WebBillingKeys {
  production?: string;
  sandbox?: string;
}

export interface WebBilling {
  apiKey: string;
  checkout: boolean;
  sandbox: boolean;
}

function trimmed(value: string | undefined): string {
  return value?.trim() ?? '';
}

export function webBilling(keys: WebBillingKeys, hostname: string | null): WebBilling {
  const production = trimmed(keys.production);
  const sandbox = trimmed(keys.sandbox);
  const live = WEB_BILLING_KEY.test(production) && !production.startsWith(SANDBOX_PREFIX) ? production : '';
  if (hostname === PRODUCTION_HOST) return {apiKey: live, checkout: live !== '', sandbox: false};
  if (SANDBOX_KEY.test(sandbox)) return {apiKey: sandbox, checkout: true, sandbox: true};
  return {apiKey: live, checkout: false, sandbox: false};
}
