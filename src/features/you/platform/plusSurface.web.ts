import type {ManageLink} from './plusSurface';

export type {ManageLink};

export function manageLink(url: string): ManageLink {
  return {href: url};
}
