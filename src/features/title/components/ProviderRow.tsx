import type {JSX} from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import {ProviderLogo} from '@/core/ui/components/ProviderLogo';
import {railGutter} from '@/core/ui/components/Rail';
import {Heading, Text} from '@/core/ui/components/Text';
import {Touchable} from '@/core/ui/components/Touchable';
import {useWindowClass} from '@/core/ui/layout/useWindowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {externalLinkProps} from '../platform/titlePlatform';
import type {ProviderOffer} from '../titleModel';
import {OFFER_LABELS} from '../titleModel';

export type {ProviderOffer};

export interface ProviderRowProps {
  label: string;
  offers: readonly ProviderOffer[];
  watchLink: string | null;
  onOpen: (offer: ProviderOffer) => void;
  showOfferType?: boolean;
}

export const TILE_WIDTH = 72;
export const TILE_LOGO = 48;
export const TILE_HEIGHT = 84;
export const OPENS_IN_BROWSER = 'Opens viewing options in your browser.';

export function providerTileLabel(offer: ProviderOffer, showOfferType: boolean): string {
  return showOfferType ? `${offer.provider.name} · ${OFFER_LABELS[offer.type]}` : offer.provider.name;
}

export function providerTileName(offer: ProviderOffer, interactive: boolean): string {
  const base = `${offer.provider.name}, ${OFFER_LABELS[offer.type]}`;
  return interactive ? `${base}. ${OPENS_IN_BROWSER}` : base;
}

function TileBody({offer, showOfferType}: {offer: ProviderOffer; showOfferType: boolean}) {
  return (
    <>
      <ProviderLogo provider={offer.provider} size={TILE_LOGO} decorative/>
      <Text variant="bodySmall" align="center" numberOfLines={2} style={styles.name}>{providerTileLabel(offer, showOfferType)}</Text>
    </>
  );
}

export function ProviderRow({label, offers, watchLink, onOpen, showOfferType = false}: ProviderRowProps): JSX.Element | null {
  const theme = useTheme();
  const windowClass = useWindowClass() ?? 'compact';
  const gutter = railGutter(theme.layout.gutter[windowClass]);
  if (offers.length === 0) return null;
  const tile = [styles.tile, {minHeight: TILE_HEIGHT, gap: theme.space.xs}];
  return (
    <View style={[styles.row, {gap: theme.space.sm}]}>
      <View style={gutter}>
        <Heading level={3} variant="titleMedium">{label}</Heading>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        role="list"
        aria-label={label}
        contentContainerStyle={[styles.list, {gap: theme.space.sm}, gutter]}
      >
        {offers.map((offer) => (
          <View role="listitem" key={`${offer.type}:${offer.provider.id}`}>
            {watchLink === null ? (
              <View role="img" aria-label={providerTileName(offer, false)} style={tile}>
                <TileBody offer={offer} showOfferType={showOfferType}/>
              </View>
            ) : (
              <Touchable
                {...externalLinkProps(watchLink, () => onOpen(offer))}
                role="link"
                aria-label={providerTileName(offer, true)}
                shape="small"
                style={tile}
              >
                <TileBody offer={offer} showOfferType={showOfferType}/>
              </Touchable>
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {alignSelf: 'stretch'},
  list: {flexDirection: 'row', alignItems: 'flex-start'},
  tile: {width: TILE_WIDTH, alignItems: 'center'},
  name: {alignSelf: 'stretch'},
});
