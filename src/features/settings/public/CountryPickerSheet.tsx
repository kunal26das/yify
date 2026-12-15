import type {JSX, ReactNode} from 'react';
import {useMemo, useState} from 'react';
import {View} from 'react-native';
import type {Preferences} from '@/core/domain/preferences';
import type {RegionCode} from '@/core/domain/providers';
import {ErrorState} from '@/core/ui/components/ErrorState';
import {ListItem} from '@/core/ui/components/ListItem';
import {Sheet} from '@/core/ui/components/Sheet';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {Text} from '@/core/ui/components/Text';
import {TextField} from '@/core/ui/components/TextField';
import {useTheme} from '@/core/ui/theme/useTheme';
import {DEFAULT_REGION} from '../regionDetection';
import {filterRegions, regionName, sortRegions} from '../regionNames';
import {setPreference, usePreferences} from './preferences';
import {useDetectedRegion} from './region';
import {useRegions} from './streaming';

export const COUNTRY_COPY = {
  title: 'Country',
  search: 'Search countries',
  loadError: "Couldn't load countries",
} as const;

export function deviceCountryLabel(name: string): string {
  return `Use device country (${name})`;
}

export function noCountriesMatch(query: string): string {
  return `No countries match “${query.trim()}”`;
}

function selectManualRegion(preferences: Preferences): RegionCode | null {
  return preferences.region;
}

export function CountryPickerSheet({open, onClose}: {open: boolean; onClose: () => void}): JSX.Element | null {
  const theme = useTheme();
  const {regions, status, retry} = useRegions();
  const manual = usePreferences(selectManualRegion);
  const detected = useDetectedRegion();
  const [query, setQuery] = useState('');
  const sorted = useMemo(() => sortRegions(regions), [regions]);
  const visible = filterRegions(sorted, query);
  const deviceCode = detected?.code ?? DEFAULT_REGION;

  const choose = (code: RegionCode | null) => {
    setPreference('region', code);
    setQuery('');
    onClose();
  };

  let list: ReactNode;
  if (status === 'error') {
    list = <ErrorState title={COUNTRY_COPY.loadError} onRetry={retry} size="section"/>;
  } else if (status === 'loading') {
    list = <View style={{padding: theme.space.lg}} aria-busy><Skeleton shape="text" width="100%" lines={6}/></View>;
  } else if (visible.length === 0) {
    list = <Text variant="bodyMedium" color="onSurfaceVariant" style={{padding: theme.space.lg}}>{noCountriesMatch(query)}</Text>;
  } else {
    list = visible.map((region) => (
      <ListItem
        key={region.code}
        headline={region.name}
        trailing={{kind: 'check', checked: manual === region.code}}
        onPress={() => choose(region.code)}
      />
    ));
  }

  return (
    <Sheet open={open} onClose={onClose} title={COUNTRY_COPY.title}>
      <View style={{gap: theme.space.sm, marginHorizontal: -theme.space.xl}}>
        <View style={{paddingHorizontal: theme.space.xl}}>
          <TextField label={COUNTRY_COPY.search} value={query} onChangeText={setQuery}/>
        </View>
        <ListItem
          headline={deviceCountryLabel(regionName(regions, deviceCode))}
          leading={{kind: 'icon', icon: 'public'}}
          trailing={{kind: 'check', checked: manual === null}}
          onPress={() => choose(null)}
        />
        <View style={{height: 1, backgroundColor: theme.colors.outlineVariant}}/>
        {list}
      </View>
    </Sheet>
  );
}
