import {useMemo} from 'react';
import type {EntryKey} from '@/core/domain/keys';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {Rail} from '@/core/ui/components/Rail';
import {useProviderCatalog} from '@/features/settings/public/streaming';
import {servicesSubtitle} from '../copy';
import type {HomeSection} from '../homeSections';
import {useAvailabilityLookup} from '../hooks/useAvailabilityLookup';
import type {ServicesRailState} from '../hooks/useServicesRail';
import {railItems} from '../railItems';
import {serviceNames, serviceProvider} from '../servicesMatch';

export interface ServicesSectionProps {
  section: Extract<HomeSection, {kind: 'services'}>;
  rail: ServicesRailState;
  watched: ReadonlySet<EntryKey>;
  onOpen: (item: MediaCardItem) => void;
}

export function ServicesSection({section, rail, watched, onOpen}: ServicesSectionProps) {
  const catalog = useProviderCatalog(rail.region);
  const subtitle = useMemo(() => servicesSubtitle(serviceNames(rail.services, catalog.providers), rail.services.length), [rail.services, catalog.providers]);
  const keys = useMemo(() => rail.items.map((title) => title.key), [rail.items]);
  const lookup = useAvailabilityLookup(keys, rail.region, keys.length > 0);
  const items = useMemo(
    () => railItems(rail.items, watched, (key) => serviceProvider(lookup.byKey.get(key), rail.services)),
    [rail.items, rail.services, watched, lookup],
  );
  return (
    <Rail
      title={section.title}
      subtitle={subtitle ?? undefined}
      items={items}
      status={rail.status}
      onRetry={rail.retry}
      seeAll={{href: section.seeAll}}
      surface="home"
      onOpen={onOpen}
    />
  );
}
