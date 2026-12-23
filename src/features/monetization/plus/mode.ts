export type PlusMode = 'web_checkout' | 'web_link';

export function plusMode(platform: 'android' | 'web', desktop: boolean): PlusMode {
  return platform === 'web' && !desktop ? 'web_checkout' : 'web_link';
}
