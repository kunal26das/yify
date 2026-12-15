import {ScrollView, StyleSheet, View} from 'react-native';
import type {SearchUrlState} from '@/core/domain/search';
import {Button} from '@/core/ui/components/Button';
import {Chip} from '@/core/ui/components/Chip';
import {useTheme} from '@/core/ui/theme/useTheme';
import {SEARCH_COPY, sortAccessibleName} from '../copy';
import {useBleedStyle, useGutterStyle} from '../platform/gutter';
import type {SearchMode, SheetName} from '../searchState';
import {activeFilterCount, ratingLabel, servicesActive, sortLabel, typeChipValue, yearLabel} from '../searchState';

export interface SearchChipsProps {
  mode: SearchMode;
  state: SearchUrlState;
  bleed: boolean;
  genreValue: string | null;
  sortChip: boolean;
  openSheet: SheetName | null;
  onOpenSheet: (sheet: SheetName) => void;
  onToggleServices: () => void;
  onClearFilters: () => void;
}

export function SearchChips({mode, state, bleed, genreValue, sortChip, openSheet, onOpenSheet, onToggleServices, onClearFilters}: SearchChipsProps) {
  const theme = useTheme();
  const gutter = useGutterStyle();
  const bleedStyle = useBleedStyle();
  const browse = mode === 'browse';
  const sort = sortLabel(state.sort);
  return (
    <View dataSet={{searchFilters: ''}} style={bleed ? bleedStyle : undefined}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[gutter, styles.row, {gap: theme.space.sm, paddingVertical: theme.space.md}]}
      >
        <Chip kind="dropdown" label={SEARCH_COPY.typeChip} value={typeChipValue(state, mode)} expanded={openSheet === 'type'} onPress={() => onOpenSheet('type')}/>
        {browse ? (
          <>
            <Chip kind="dropdown" label={SEARCH_COPY.genreChip} value={genreValue} expanded={openSheet === 'genre'} onPress={() => onOpenSheet('genre')}/>
            <Chip kind="dropdown" label={SEARCH_COPY.yearChip} value={yearLabel(state.yearFrom, state.yearTo)} expanded={openSheet === 'year'} onPress={() => onOpenSheet('year')}/>
            <Chip kind="dropdown" label={SEARCH_COPY.ratingChip} value={ratingLabel(state.ratingMin)} expanded={openSheet === 'rating'} onPress={() => onOpenSheet('rating')}/>
            <Chip kind="filter" label={SEARCH_COPY.servicesChip} selected={servicesActive(state)} onPress={onToggleServices}/>
            {sortChip ? (
              <Chip
                kind="dropdown"
                label={`${SEARCH_COPY.sortChip}: ${sort}`}
                value={state.sort === 'popular' ? null : `${SEARCH_COPY.sortChip}: ${sort}`}
                accessibilityLabel={sortAccessibleName(sort)}
                expanded={openSheet === 'sort'}
                onPress={() => onOpenSheet('sort')}
              />
            ) : null}
            {activeFilterCount(state) >= 2 ? <Button variant="text" label={SEARCH_COPY.clearFilters} onPress={onClearFilters}/> : null}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center'},
});
