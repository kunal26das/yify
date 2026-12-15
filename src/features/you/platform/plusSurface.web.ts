import type {ManageLink, PlusSurface} from './plusSurface';

export type {ManageLink, PlusSurface};

export const PLUS_SURFACE: PlusSurface = 'web';
export const WEB_CHECKOUT: boolean = process.env.EXPO_PUBLIC_WEB_CHECKOUT === '1';

export function manageLink(url: string): ManageLink {
  return {href: url};
}
