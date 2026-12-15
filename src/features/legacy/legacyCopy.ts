import {APP_NAME} from '@/core/config/app';

export const LEGACY_COPY = {
  barTitle: 'Older link',
  resolvingTitle: 'Opening link',
  resolvingLabel: 'Finding this title in the new catalog',
  searchTitle: 'Opening search',
  oldLinkTitle: `This link is from an older version of ${APP_NAME}`,
  oldLinkBody: "We couldn't find this title in the new catalog.",
  search: 'Search for it',
  home: 'Go to Home',
  errorTitle: "Couldn't open this link right now",
} as const;
