import type {IconName} from '@/core/ui/icons/glyphs';
import {ANIME_ENTRY_COPY} from '../animeModel';
import {useAnimeAccess} from './access';

export const ANIME_HREF = '/anime';

export interface AnimeLink {
  label: string;
  href: string;
  icon: IconName;
}

const ANIME_LINK: AnimeLink = {label: ANIME_ENTRY_COPY.headline, href: ANIME_HREF, icon: 'tv'};

export function useAnimeLink(): AnimeLink | null {
  return useAnimeAccess().status === 'allowed' ? ANIME_LINK : null;
}
