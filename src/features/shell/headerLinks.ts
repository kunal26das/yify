import type {HeaderLinkItem} from '@/core/ui/navigation/WebHeader';
import {useAnimeLink} from '@/features/anime/public/animeLink';

export function useHeaderLinks(pathname?: string): readonly HeaderLinkItem[] {
  const anime = useAnimeLink();
  if (anime === null) return [];
  return [{label: anime.label, href: anime.href, current: pathname === anime.href}];
}
