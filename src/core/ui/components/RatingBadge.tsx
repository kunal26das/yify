import {StyleSheet, View} from 'react-native';
import {formatRating} from '../format';
import {useTheme} from '../theme/useTheme';
import {Icon} from './Icon';
import {Text} from './Text';

export interface RatingBadgeProps {
  value: number | null;
  votes?: number | null;
  size?: 'small' | 'medium';
  scale?: boolean;
}

export const MIN_RATING_VOTES = 10;

export function ratingLabel(value: number): string {
  return `Rated ${formatRating(value)} out of 10`;
}

export function ratingText(value: number, scale = true): string {
  return scale ? `${formatRating(value)}/10` : formatRating(value);
}

export function isRatingShown(value: number | null, votes?: number | null): value is number {
  return value !== null && Number.isFinite(value) && value > 0 && (votes ?? MIN_RATING_VOTES) >= MIN_RATING_VOTES;
}

export function RatingBadge({value, votes, size = 'medium', scale = true}: RatingBadgeProps) {
  const theme = useTheme();
  if (!isRatingShown(value, votes)) return null;
  return (
    <View role="img" aria-label={ratingLabel(value)} style={[styles.row, {gap: theme.space.xs}]}>
      <Icon name="star" filled size={size === 'small' ? 18 : 20} color="ratingStar"/>
      <Text variant={size === 'small' ? 'bodySmall' : 'labelLarge'} aria-hidden>{ratingText(value, scale)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({row: {flexDirection: 'row', alignItems: 'center'}});
