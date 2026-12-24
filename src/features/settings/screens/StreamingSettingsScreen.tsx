import {useState} from 'react';
import {ScrollView, View} from 'react-native';
import {STATIC_PAGE_NAMES, staticPageTitle} from '@/core/config/seo';
import {ListItem} from '@/core/ui/components/ListItem';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {SectionHeader} from '@/core/ui/components/SectionHeader';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {useTheme} from '@/core/ui/theme/useTheme';
import {ServicesGrid} from '../components/ServicesGrid';
import {CountryPickerSheet} from '../public/CountryPickerSheet';
import {useEffectiveRegion, useRegionSource} from '../public/region';
import {useRegions} from '../public/streaming';
import {regionName} from '../regionNames';

export const STREAMING_COPY = {
  country: 'Country',
  automatic: 'Based on your device',
  services: 'Your streaming services',
  servicesBody: "Pick the services you pay for. We'll show them first.",
} as const;

export function StreamingSettingsScreen() {
  const theme = useTheme();
  const title = STATIC_PAGE_NAMES.streaming;
  const region = useEffectiveRegion();
  const source = useRegionSource();
  const {regions} = useRegions();
  const [countryOpen, setCountryOpen] = useState(false);
  return (
    <ScreenScaffold title={title} documentTitle={staticPageTitle('streaming')} width="reading" topBar={<TopAppBar variant="small" title={title} back/>}>
      <ScrollView contentContainerStyle={{paddingVertical: theme.space.sm, gap: theme.space.lg}} keyboardShouldPersistTaps="handled">
        <ListItem
          headline={STREAMING_COPY.country}
          supporting={source === 'manual' ? undefined : STREAMING_COPY.automatic}
          leading={{kind: 'icon', icon: 'public'}}
          trailing={{kind: 'text', text: regionName(regions, region)}}
          onPress={() => setCountryOpen(true)}
        />
        <View style={{paddingHorizontal: theme.space.lg, gap: theme.space.md}}>
          <SectionHeader title={STREAMING_COPY.services} subtitle={STREAMING_COPY.servicesBody}/>
          <ServicesGrid region={region}/>
        </View>
      </ScrollView>
      <CountryPickerSheet open={countryOpen} onClose={() => setCountryOpen(false)}/>
    </ScreenScaffold>
  );
}
