import type {ReactNode} from 'react';
import {useEffect, useMemo, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import type {CatalogProvider, RegionCode} from '@/core/domain/providers';
import {Badge} from '@/core/ui/components/Badge';
import {ErrorState} from '@/core/ui/components/ErrorState';
import {ProviderLogo} from '@/core/ui/components/ProviderLogo';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {showSnackbar} from '@/core/ui/components/SnackbarHost';
import {Text} from '@/core/ui/components/Text';
import {TextField} from '@/core/ui/components/TextField';
import {Touchable} from '@/core/ui/components/Touchable';
import {useTheme} from '@/core/ui/theme/useTheme';
import {MAX_SERVICES_PER_REGION, saveMyServices, useMyServices, useProviderCatalog} from '../public/streaming';
import {trackSettingChange} from '../settingChanges';

export const SERVICES_COPY = {
  filter: 'Find a service',
  updated: 'Services updated',
  attribution: 'Streaming data from JustWatch',
  limit: `You can pick up to ${MAX_SERVICES_PER_REGION} services.`,
  loadError: "Couldn't load streaming services",
} as const;

export const SERVICES_NOTICE_MS = 2000;
const TILE_WIDTH = 88;
const SKELETON_TILES = 8;

export function noServicesMatch(query: string): string {
  return `No services match “${query.trim()}”`;
}

export function sortProviders(providers: readonly CatalogProvider[]): CatalogProvider[] {
  return [...providers].sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name, 'en'));
}

export function filterProviders(providers: readonly CatalogProvider[], query: string): CatalogProvider[] {
  const needle = query.trim().toLocaleLowerCase();
  if (needle.length === 0) return [...providers];
  return providers.filter((provider) => provider.name.toLocaleLowerCase().includes(needle));
}

export function toggledServices(selected: readonly number[], id: number): number[] {
  return selected.includes(id) ? selected.filter((current) => current !== id) : [...selected, id];
}

function announce(count: number): void {
  showSnackbar({message: SERVICES_COPY.updated, duration: 'short', key: 'services-updated'});
  trackSettingChange('services', String(count));
}

export interface SavedNotice {
  schedule(count: number): void;
  flush(): void;
}

export function createSavedNotice(delayMs: number, onNotice: (count: number) => void): SavedNotice {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let latest = 0;
  return {
    schedule(count) {
      latest = count;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        onNotice(latest);
      }, delayMs);
    },
    flush() {
      if (timer === null) return;
      clearTimeout(timer);
      timer = null;
      onNotice(latest);
    },
  };
}

function useSavedNotice(): SavedNotice {
  const [notice] = useState(() => createSavedNotice(SERVICES_NOTICE_MS, announce));
  useEffect(() => () => notice.flush(), [notice]);
  return notice;
}

function ProviderTile({provider, selected, onToggle}: {provider: CatalogProvider; selected: boolean; onToggle: () => void}) {
  const theme = useTheme();
  return (
    <Touchable
      role="checkbox"
      aria-checked={selected}
      aria-label={provider.name}
      onPress={onToggle}
      shape="medium"
      style={[styles.tile, {width: TILE_WIDTH, paddingVertical: theme.space.sm, gap: theme.space.xs}]}
    >
      <View>
        <ProviderLogo provider={provider} size={48} decorative/>
        {selected ? (
          <View style={styles.check}>
            <Badge size="large" tone="primary" icon="check"/>
          </View>
        ) : null}
      </View>
      <Text variant="labelMedium" align="center" numberOfLines={2}>{provider.name}</Text>
    </Touchable>
  );
}

export function ServicesGrid({region}: {region: RegionCode}) {
  const theme = useTheme();
  const catalog = useProviderCatalog(region);
  const selected = useMyServices(region);
  const [query, setQuery] = useState('');
  const notice = useSavedNotice();
  const sorted = useMemo(() => sortProviders(catalog.providers), [catalog.providers]);
  const visible = filterProviders(sorted, query);

  const toggle = (id: number) => {
    const next = toggledServices(selected, id);
    if (!saveMyServices(region, next)) {
      showSnackbar({message: SERVICES_COPY.limit});
      return;
    }
    notice.schedule(next.length);
  };

  let body: ReactNode;
  if (catalog.status === 'error') {
    body = <ErrorState title={SERVICES_COPY.loadError} onRetry={catalog.retry} size="section"/>;
  } else if (catalog.status === 'loading') {
    body = (
      <View style={[styles.grid, {gap: theme.space.sm}]} aria-busy>
        {Array.from({length: SKELETON_TILES}, (_, index) => (
          <View key={index} style={[styles.tile, {width: TILE_WIDTH, paddingVertical: theme.space.sm, gap: theme.space.xs}]}>
            <Skeleton shape="rect" width={48} height={48} radius="medium"/>
            <Skeleton shape="text" width={64}/>
          </View>
        ))}
      </View>
    );
  } else if (visible.length === 0 && query.trim().length > 0) {
    body = <Text variant="bodyMedium" color="onSurfaceVariant">{noServicesMatch(query)}</Text>;
  } else {
    body = (
      <View style={[styles.grid, {gap: theme.space.sm}]}>
        {visible.map((provider) => (
          <ProviderTile key={provider.id} provider={provider} selected={selected.includes(provider.id)} onToggle={() => toggle(provider.id)}/>
        ))}
      </View>
    );
  }

  return (
    <View style={{gap: theme.space.md}}>
      <TextField label={SERVICES_COPY.filter} value={query} onChangeText={setQuery}/>
      {body}
      <Text variant="bodySmall" color="onSurfaceVariant">{SERVICES_COPY.attribution}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {flexDirection: 'row', flexWrap: 'wrap'},
  tile: {alignItems: 'center'},
  check: {position: 'absolute', top: -6, right: -10},
});
