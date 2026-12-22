import {useMemo} from 'react';
import type {EntryKey} from '@/core/domain/keys';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {Rail} from '@/core/ui/components/Rail';
import type {HomeSection} from '../homeSections';
import {NO_RAIL_ITEMS, railItems} from '../railItems';

export interface RailSectionProps {
  section: Extract<HomeSection, {kind: 'rail'}>;
  watched: ReadonlySet<EntryKey>;
  mounted: boolean;
  onOpen: (item: MediaCardItem) => void;
}

export function RailSection({section, watched, mounted, onOpen}: RailSectionProps) {
  const titles = mounted ? section.items ?? undefined : undefined;
  const items = useMemo(() => (titles === undefined ? NO_RAIL_ITEMS : railItems(titles, watched)), [titles, watched]);
  return (
    <Rail
      title={section.title}
      variant={section.variant}
      items={items}
      status={titles === undefined ? 'loading' : 'ready'}
      seeAll={section.seeAll === null ? undefined : {href: section.seeAll}}
      surface="home"
      onOpen={onOpen}
    />
  );
}
