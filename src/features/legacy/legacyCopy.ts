import {APP_NAME} from '@/core/config/app';

export const LEGACY_COPY = {
  barTitle: 'Older link',
  resolvingTitle: 'Opening link',
  resolvingLabel: 'Opening this title',
  searchTitle: 'Opening search',
  oldLinkTitle: `This link is from an older version of ${APP_NAME}`,
  oldLinkBody: "We couldn't find this title in the new catalog.",
  search: 'Search for it',
  home: 'Go to Home',
} as const;
