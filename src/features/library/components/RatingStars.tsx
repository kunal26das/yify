import {StyleSheet, View} from 'react-native';
import type {HalfStars} from '@/core/domain/library';
import {Icon} from '@/core/ui/components/Icon';
import {ratingLabel} from '../diaryView';
import {STAR_COUNT, starGlyph} from './StarRating';

export function RatingStars({rating}: {rating: HalfStars}) {
  return (
    <View role="img" aria-label={ratingLabel(rating)} style={styles.row}>
      {Array.from({length: STAR_COUNT}, (_, index) => {
        const glyph = starGlyph(index + 1, rating);
        const empty = glyph.icon === 'star' && !glyph.filled;
        return <Icon key={index} name={glyph.icon} size={18} filled={glyph.filled} color={empty ? 'outline' : 'ratingStar'}/>;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center'},
});
