import {ScrollView, StyleSheet, View} from 'react-native';
import type {SearchUrlState} from '@/core/domain/search';
import {Button} from '@/core/ui/components/Button';
import {Chip} from '@/core/ui/components/Chip';
import {useTheme} from '@/core/ui/theme/useTheme';
import {SEARCH_COPY} from '../copy';
import {useBleedStyle, useGutterStyle} from '../platform/gutter';
import type {SheetName} from '../searchState';
import {activeFilterCount, genreLabel, orderLabel, qualityLabel, ratingLabel, sortLabel} from '../searchState';

export interface SearchChipsProps {
  state: SearchUrlState;
  bleed: boolean;
  openSheet: SheetName | null;
  onOpenSheet: (sheet: SheetName) => void;
  onClearFilters: () => void;
}

export function SearchChips({state, bleed, openSheet, onOpenSheet, onClearFilters}: SearchChipsProps) {
  const theme = useTheme();
  const gutter = useGutterStyle();
  const bleedStyle = useBleedStyle();
  return (
    <View dataSet={{searchFilters: ''}} style={bleed ? bleedStyle : undefined}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[gutter, styles.row, {gap: theme.space.sm, paddingVertical: theme.space.md}]}
      >
        <Chip kind="dropdown" label={SEARCH_COPY.genreChip} value={genreLabel(state.genre)} expanded={openSheet === 'genre'} onPress={() => onOpenSheet('genre')}/>
        <Chip kind="dropdown" label={SEARCH_COPY.qualityChip} value={qualityLabel(state.quality)} expanded={openSheet === 'quality'} onPress={() => onOpenSheet('quality')}/>
        <Chip kind="dropdown" label={SEARCH_COPY.ratingChip} value={ratingLabel(state.rating)} expanded={openSheet === 'rating'} onPress={() => onOpenSheet('rating')}/>
        <Chip
          kind="dropdown"
          label={SEARCH_COPY.sortChip}
          value={state.sort === null ? null : `${SEARCH_COPY.sortChip}: ${sortLabel(state.sort)}`}
          accessibilityLabel={`${SEARCH_COPY.sortChip}: ${state.sort === null ? 'default' : sortLabel(state.sort)}`}
          expanded={openSheet === 'sort'}
          onPress={() => onOpenSheet('sort')}
        />
        <Chip kind="dropdown" label={SEARCH_COPY.orderChip} value={state.order === null ? null : orderLabel(state.order)} expanded={openSheet === 'order'} onPress={() => onOpenSheet('order')}/>
        {activeFilterCount(state) >= 2 ? <Button variant="text" label={SEARCH_COPY.clearFilters} onPress={onClearFilters}/> : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center'},
});
