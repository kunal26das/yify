import type {JSX} from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import {ProviderLogo} from '@/core/ui/components/ProviderLogo';
import {railGutter} from '@/core/ui/components/Rail';
import {Tag} from '@/core/ui/components/Tag';
import {Text} from '@/core/ui/components/Text';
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
  highlight?: boolean;
}

export const TILE_MIN_HEIGHT = 48;
const TILE_MAX_WIDTH = 260;
const TILE_PADDING = 4;

export function providerTileName(offer: ProviderOffer, interactive: boolean): string {
  const base = `${offer.provider.name}, ${OFFER_LABELS[offer.type]}`;
  return interactive ? `${base}. Opens viewing options in your browser.` : base;
}

function TileBody({offer, highlight}: {offer: ProviderOffer; highlight: boolean}) {
  const theme = useTheme();
  return (
    <>
      <ProviderLogo provider={offer.provider} size={40} decorative/>
      <Text variant="labelLarge" numberOfLines={1} style={[styles.name, {paddingRight: theme.space.xs}]}>
        {offer.provider.name}
        {highlight ? <Text variant="bodyMedium" color="onSurfaceVariant">{` · ${OFFER_LABELS[offer.type]}`}</Text> : null}
      </Text>
    </>
  );
}

export function ProviderRow({label, offers, watchLink, onOpen, highlight = false}: ProviderRowProps): JSX.Element | null {
  const theme = useTheme();
  const windowClass = useWindowClass() ?? 'compact';
  const gutter = railGutter(theme.layout.gutter[windowClass]);
  if (offers.length === 0) return null;
  const tile = [
    styles.tile,
    {
      minHeight: TILE_MIN_HEIGHT,
      gap: theme.space.sm,
      padding: TILE_PADDING,
      paddingRight: theme.space.md,
      borderRadius: theme.shape.small,
      borderColor: theme.colors.outline,
    },
  ];
  return (
    <View style={[styles.row, {gap: theme.space.sm}]}>
      <View style={gutter}>
        {highlight ? <Tag label={label}/> : <Text variant="titleMedium">{label}</Text>}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} role="list" aria-label={label} contentContainerStyle={[styles.list, {gap: theme.space.sm}, gutter]}>
        {offers.map((offer) => (
          <View role="listitem" key={`${offer.type}:${offer.provider.id}`}>
            {watchLink === null ? (
              <View role="img" aria-label={providerTileName(offer, false)} style={tile}>
                <TileBody offer={offer} highlight={highlight}/>
              </View>
            ) : (
              <Touchable
                {...externalLinkProps(watchLink, () => onOpen(offer))}
                aria-label={providerTileName(offer, true)}
                accessibilityRole="link"
                shape="small"
                style={tile}
              >
                <TileBody offer={offer} highlight={highlight}/>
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
  list: {flexDirection: 'row'},
  tile: {flexDirection: 'row', alignItems: 'center', borderWidth: 1, maxWidth: TILE_MAX_WIDTH},
  name: {flexShrink: 1},
});
