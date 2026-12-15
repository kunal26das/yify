import type {JSX} from 'react';
import {useState} from 'react';
import {StyleSheet, View} from 'react-native';
import type {MediaType} from '@/core/domain/keys';
import type {RegionAvailability} from '@/core/domain/providers';
import {contentId, track} from '@/core/platform/telemetry/events';
import {Button} from '@/core/ui/components/Button';
import {Chip} from '@/core/ui/components/Chip';
import {ErrorState} from '@/core/ui/components/ErrorState';
import {railGutter} from '@/core/ui/components/Rail';
import {SectionHeader} from '@/core/ui/components/SectionHeader';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {Text} from '@/core/ui/components/Text';
import {Touchable} from '@/core/ui/components/Touchable';
import {VisuallyHidden} from '@/core/ui/components/VisuallyHidden';
import {useWindowClass} from '@/core/ui/layout/useWindowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {CountryPickerSheet} from '@/features/settings/public/CountryPickerSheet';
import {useEffectiveRegion} from '@/features/settings/public/region';
import {ServicesPickerSheet} from '@/features/settings/public/ServicesPickerSheet';
import {useMyServices, useRegions} from '@/features/settings/public/streaming';
import {externalLinkProps} from '../platform/titlePlatform';
import type {ProviderOffer} from '../titleModel';
import {hasOffers, JUSTWATCH_URL, PROVIDER_MONETIZATION, providerRows, regionName, TITLE_COPY} from '../titleModel';
import {ProviderRow, TILE_MIN_HEIGHT} from './ProviderRow';

export interface WhereToWatchProps {
  type: MediaType;
  id: number;
  availability: RegionAvailability | null;
  status: 'loading' | 'ready' | 'error';
  onRetry: () => void;
}

const SKELETON_ROWS = 2;
const SKELETON_TILES = 4;
const SKELETON_TILE_WIDTH = 120;

export function emptyCopy(country: string): string {
  return `Not available to stream, rent or buy in ${country} right now.`;
}

function LoadingRows() {
  const theme = useTheme();
  return (
    <View aria-busy style={{gap: theme.space.lg}}>
      <VisuallyHidden>Loading streaming options</VisuallyHidden>
      {Array.from({length: SKELETON_ROWS}, (_, row) => (
        <View key={row} style={{gap: theme.space.sm}}>
          <Skeleton shape="text" width={96} height={16}/>
          <View style={[styles.tiles, {gap: theme.space.sm}]}>
            {Array.from({length: SKELETON_TILES}, (_, tile) => (
              <Skeleton key={tile} shape="rect" width={SKELETON_TILE_WIDTH} height={TILE_MIN_HEIGHT} radius="small"/>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

export function WhereToWatch({type, id, availability, status, onRetry}: WhereToWatchProps): JSX.Element {
  const theme = useTheme();
  const windowClass = useWindowClass() ?? 'compact';
  const gutter = railGutter(theme.layout.gutter[windowClass]);
  const region = useEffectiveRegion();
  const services = useMyServices(region);
  const {regions} = useRegions();
  const [countryOpen, setCountryOpen] = useState(false);
  const [servicesOpen, setServicesOpen] = useState(false);
  const country = regionName(region, regions);
  const ready = status === 'ready' && availability !== null;
  const rows = ready ? providerRows(availability, services) : [];
  const watchLink = availability?.link ?? null;

  const onOpen = (offer: ProviderOffer) => {
    track({
      name: 'watch_provider_open',
      params: {content_type: type, content_id: contentId(type, id), provider_id: offer.provider.id, monetization: PROVIDER_MONETIZATION[offer.type], region},
    });
  };

  let body: JSX.Element;
  if (status === 'error') {
    body = (
      <View style={gutter}>
        <ErrorState size="inline" title={TITLE_COPY.streamingError} onRetry={onRetry}/>
      </View>
    );
  } else if (!ready) {
    body = <View style={gutter}><LoadingRows/></View>;
  } else if (!hasOffers(availability)) {
    body = (
      <View style={[gutter, styles.empty, {gap: theme.space.xs}]}>
        <Text variant="bodyMedium">{emptyCopy(country)}</Text>
        <Button label={TITLE_COPY.changeCountry} variant="text" onPress={() => setCountryOpen(true)}/>
      </View>
    );
  } else {
    body = (
      <View style={{gap: theme.space.lg}}>
        {rows.map((row) => (
          <ProviderRow key={row.key} label={row.label} offers={row.offers} watchLink={watchLink} onOpen={onOpen} highlight={row.key === 'services'}/>
        ))}
      </View>
    );
  }

  return (
    <View style={[styles.section, {gap: theme.space.md}]}>
      <View style={railGutter(theme.layout.gutter[windowClass], theme.space.sm)}>
        <SectionHeader
          title={TITLE_COPY.where}
          trailing={(
            <Chip
              kind="dropdown"
              label="Country"
              value={country}
              icon="public"
              expanded={countryOpen}
              accessibilityLabel={`Country: ${country}. Change country`}
              onPress={() => setCountryOpen(true)}
            />
          )}
        />
      </View>
      {body}
      <View style={[gutter, styles.footer]}>
        {ready && services.length === 0 && hasOffers(availability) ? (
          <Button label={TITLE_COPY.pickServices} variant="text" trailingIcon="chevron_right" onPress={() => setServicesOpen(true)}/>
        ) : null}
        <Touchable {...externalLinkProps(watchLink ?? JUSTWATCH_URL)} accessibilityRole="link" shape="extraSmall" contentColor="onSurfaceVariant" style={[styles.attribution, {minHeight: theme.layout.minTouchTarget}]}>
          <Text variant="bodySmall" color="onSurfaceVariant" style={styles.underline}>{TITLE_COPY.attribution}</Text>
        </Touchable>
      </View>
      <CountryPickerSheet open={countryOpen} onClose={() => setCountryOpen(false)}/>
      <ServicesPickerSheet open={servicesOpen} onClose={() => setServicesOpen(false)} region={region}/>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {alignSelf: 'stretch'},
  tiles: {flexDirection: 'row', overflow: 'hidden'},
  empty: {alignItems: 'flex-start'},
  footer: {alignItems: 'flex-start'},
  attribution: {justifyContent: 'center'},
  underline: {textDecorationLine: 'underline'},
});
