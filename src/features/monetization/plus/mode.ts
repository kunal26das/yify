export type PlusMode = 'store' | 'play_link' | 'web_checkout';

export const WEB_CHECKOUT = process.env.EXPO_PUBLIC_WEB_CHECKOUT === '1';

export function plusMode(platform: 'android' | 'web', webCheckout: boolean): PlusMode {
  if (platform === 'android') return 'store';
  return webCheckout ? 'web_checkout' : 'play_link';
}
