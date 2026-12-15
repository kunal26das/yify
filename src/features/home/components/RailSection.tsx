import {useMemo} from 'react';
import {View} from 'react-native';
import type {EntryKey} from '@/core/domain/keys';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {ListItem} from '@/core/ui/components/ListItem';
import {Rail} from '@/core/ui/components/Rail';
import {useTheme} from '@/core/ui/theme/useTheme';
import type {HomeSection} from '../homeSections';
import {useSectionGutter} from '../hooks/useSectionGutter';
import {NO_RAIL_ITEMS, railItems} from '../railItems';

export const STREAMING_SETTINGS_HREF = '/settings/streaming';

export interface RailSectionProps {
  section: Extract<HomeSection, {kind: 'rail'}>;
  watched: ReadonlySet<EntryKey>;
  mounted: boolean;
  onOpen: (item: MediaCardItem) => void;
}

export function RailSection({section, watched, mounted, onOpen}: RailSectionProps) {
  const theme = useTheme();
  const gutter = useSectionGutter();
  const titles = mounted ? section.rail?.items : undefined;
  const items = useMemo(() => (titles === undefined ? NO_RAIL_ITEMS : railItems(titles, watched)), [titles, watched]);
  return (
    <View>
      {section.prompt === null ? null : (
        <View style={gutter}>
          <View style={{marginHorizontal: -theme.space.lg}}>
            <ListItem headline={section.prompt} trailing={{kind: 'chevron'}} href={STREAMING_SETTINGS_HREF}/>
          </View>
        </View>
      )}
      <Rail
        title={section.title}
        variant={section.variant}
        items={items}
        status={titles === undefined ? 'loading' : 'ready'}
        seeAll={section.seeAll === null ? undefined : {href: section.seeAll}}
        surface="home"
        onOpen={onOpen}
      />
    </View>
  );
}
