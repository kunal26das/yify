import type {JSX} from 'react';
import {StyleSheet, View} from 'react-native';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {titleHref} from '@/core/navigation/hrefs';
import {Artwork} from '@/core/ui/components/Artwork';
import {Icon} from '@/core/ui/components/Icon';
import {Text} from '@/core/ui/components/Text';
import {Touchable} from '@/core/ui/components/Touchable';
import {useTheme} from '@/core/ui/theme/useTheme';
import type {FilmographyCredit} from '../personModel';

export interface CreditRowProps {
  credit: FilmographyCredit;
  onOpen: (item: MediaCardItem) => void;
}

export const CREDIT_POSTER_WIDTH = 40;

export function CreditRow({credit, onOpen}: CreditRowProps): JSX.Element {
  const theme = useTheme();
  const {title, meta, label} = credit;
  return (
    <Touchable
      href={titleHref(title.key, title.slug)}
      onPress={() => onOpen({kind: 'title', title})}
      aria-label={label}
      shape="medium"
      style={[styles.row, {gap: theme.space.lg, paddingVertical: theme.space.sm}]}
    >
      <Artwork kind="poster" path={title.posterPath} size="w154" width={CREDIT_POSTER_WIDTH} alt="" decorative rounded="small"/>
      <View style={styles.text}>
        <Text variant="titleMedium" numberOfLines={2}>{title.title}</Text>
        {meta === '' ? null : <Text variant="bodyMedium" color="onSurfaceVariant" numberOfLines={2}>{meta}</Text>}
      </View>
      <Icon name={title.type === 'movie' ? 'movie' : 'tv'} size={24} color="onSurfaceVariant"/>
    </Touchable>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center'},
  text: {flex: 1, minWidth: 0},
});
