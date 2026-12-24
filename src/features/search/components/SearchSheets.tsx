import type {ReactNode} from 'react';
import {View} from 'react-native';
import type {CatalogGenre, CatalogOrder, CatalogQuality, CatalogSort} from '@/core/domain/catalog';
import {CATALOG_GENRES} from '@/core/domain/catalog';
import type {SearchUrlState} from '@/core/domain/search';
import {ListItem} from '@/core/ui/components/ListItem';
import {Sheet} from '@/core/ui/components/Sheet';
import {useTheme} from '@/core/ui/theme/useTheme';
import {SEARCH_COPY} from '../copy';
import type {SheetName} from '../searchState';
import {effectiveFilters, ORDER_OPTIONS, QUALITY_OPTIONS, RATING_OPTIONS, ratingLabel, SORT_OPTIONS} from '../searchState';

export interface SearchSheetsProps {
  open: SheetName | null;
  onClose: () => void;
  state: SearchUrlState;
  onGenre: (genre: CatalogGenre | null) => void;
  onQuality: (quality: CatalogQuality | null) => void;
  onRating: (rating: number | null) => void;
  onSort: (sort: CatalogSort) => void;
  onOrder: (order: CatalogOrder) => void;
}

function OptionList({children}: {children: ReactNode}) {
  const theme = useTheme();
  return <View style={{marginHorizontal: -theme.space.xl}}>{children}</View>;
}

function Option({label, checked, onPress}: {label: string; checked: boolean; onPress: () => void}) {
  return <ListItem headline={label} trailing={{kind: 'check', checked}} onPress={onPress}/>;
}

export function SearchSheets({open, onClose, state, onGenre, onQuality, onRating, onSort, onOrder}: SearchSheetsProps) {
  const filters = effectiveFilters(state);
  return (
    <>
      <Sheet open={open === 'genre'} onClose={onClose} title={SEARCH_COPY.genreSheet}>
        <OptionList>
          <Option label={SEARCH_COPY.anyGenre} checked={filters.genre === null} onPress={() => onGenre(null)}/>
          {CATALOG_GENRES.map((genre) => (
            <Option key={genre.slug} label={genre.name} checked={filters.genre === genre.slug} onPress={() => onGenre(genre.slug)}/>
          ))}
        </OptionList>
      </Sheet>
      <Sheet open={open === 'quality'} onClose={onClose} title={SEARCH_COPY.qualitySheet}>
        <OptionList>
          <Option label={SEARCH_COPY.anyQuality} checked={filters.quality === null} onPress={() => onQuality(null)}/>
          {QUALITY_OPTIONS.map((option) => (
            <Option key={option.quality} label={option.label} checked={filters.quality === option.quality} onPress={() => onQuality(option.quality)}/>
          ))}
        </OptionList>
      </Sheet>
      <Sheet open={open === 'rating'} onClose={onClose} title={SEARCH_COPY.ratingSheet}>
        <OptionList>
          <Option label={SEARCH_COPY.anyRating} checked={filters.minimumRating === 0} onPress={() => onRating(null)}/>
          {RATING_OPTIONS.map((rating) => (
            <Option key={rating} label={ratingLabel(rating) ?? ''} checked={filters.minimumRating === rating} onPress={() => onRating(rating)}/>
          ))}
        </OptionList>
      </Sheet>
      <Sheet open={open === 'sort'} onClose={onClose} title={SEARCH_COPY.sortSheet}>
        <OptionList>
          {SORT_OPTIONS.map((option) => (
            <Option key={option.sort} label={option.label} checked={filters.sort === option.sort} onPress={() => onSort(option.sort)}/>
          ))}
        </OptionList>
      </Sheet>
      <Sheet open={open === 'order'} onClose={onClose} title={SEARCH_COPY.orderSheet}>
        <OptionList>
          {ORDER_OPTIONS.map((option) => (
            <Option key={option.order} label={option.label} checked={filters.order === option.order} onPress={() => onOrder(option.order)}/>
          ))}
        </OptionList>
      </Sheet>
    </>
  );
}
