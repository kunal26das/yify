import {useMemo} from 'react';
import type {EntryKey} from '@/core/domain/keys';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {Rail} from '@/core/ui/components/Rail';
import {showTitleSummary, useShowArtwork} from '@/features/title/public/showArtwork';
import type {HomeSection} from '../homeSections';
import {NO_RAIL_ITEMS, railItems} from '../railItems';

export interface ShowsSectionProps {
  section: Extract<HomeSection, {kind: 'shows'}>;
  watched: ReadonlySet<EntryKey>;
  mounted: boolean;
  onOpen: (item: MediaCardItem) => void;
}

const NO_IDS: readonly string[] = [];

export function ShowsSection({section, watched, mounted, onOpen}: ShowsSectionProps) {
  const shows = mounted ? section.items ?? undefined : undefined;
  const imdbIds = useMemo(() => (shows === undefined ? NO_IDS : shows.map((show) => show.imdbId)), [shows]);
  const artwork = useShowArtwork(imdbIds);
  const items = useMemo(() => {
    if (shows === undefined) return NO_RAIL_ITEMS;
    return railItems(shows.map((show) => showTitleSummary(show, artwork.get(show.imdbId) ?? null)), watched);
  }, [shows, artwork, watched]);
  return (
    <Rail
      title={section.title}
      variant="poster"
      items={items}
      status={shows === undefined ? 'loading' : 'ready'}
      surface="home"
      onOpen={onOpen}
    />
  );
}
