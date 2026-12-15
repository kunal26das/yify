import type {ReactNode} from 'react';
import {useState} from 'react';
import {StyleSheet, View} from 'react-native';
import type {DiscoverSort, SearchType, SearchUrlState} from '@/core/domain/search';
import type {Genre} from '@/core/domain/title';
import {Button} from '@/core/ui/components/Button';
import {ErrorState} from '@/core/ui/components/ErrorState';
import {ListItem} from '@/core/ui/components/ListItem';
import {Sheet} from '@/core/ui/components/Sheet';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {TextField} from '@/core/ui/components/TextField';
import {useTheme} from '@/core/ui/theme/useTheme';
import {SEARCH_COPY} from '../copy';
import type {SearchMode, SheetName} from '../searchState';
import {
  browseType, customYearRange, genresFor, isCustomYearRange, RATING_OPTIONS, ratingLabel, SORT_OPTIONS, TYPE_OPTIONS, YEAR_PRESETS,
} from '../searchState';

export interface GenreOptions {
  genres: readonly Genre[];
  status: 'loading' | 'ready' | 'error';
  retry(): void;
}

export interface SearchSheetsProps {
  open: SheetName | null;
  onClose: () => void;
  mode: SearchMode;
  state: SearchUrlState;
  genres: GenreOptions;
  onType: (type: SearchType) => void;
  onGenre: (id: number | null) => void;
  onYears: (from: number | null, to: number | null) => void;
  onRating: (min: number | null) => void;
  onSort: (sort: DiscoverSort) => void;
}

const YEAR_FIELD_LENGTH = 4;

function OptionList({children}: {children: ReactNode}) {
  const theme = useTheme();
  return <View style={{marginHorizontal: -theme.space.xl}}>{children}</View>;
}

function Option({label, checked, onPress}: {label: string; checked: boolean; onPress: () => void}) {
  return <ListItem headline={label} trailing={{kind: 'check', checked}} onPress={onPress}/>;
}

function digits(text: string): string {
  return text.replace(/\D/g, '').slice(0, YEAR_FIELD_LENGTH);
}

function yearText(year: number | null): string {
  return year === null ? '' : String(year);
}

function YearSheet({open, onClose, state, onYears}: {open: boolean; onClose: () => void; state: SearchUrlState; onYears: SearchSheetsProps['onYears']}) {
  const theme = useTheme();
  const [form, setForm] = useState({open, custom: isCustomYearRange(state), from: yearText(state.yearFrom), to: yearText(state.yearTo)});
  if (form.open !== open) {
    setForm(open ? {open, custom: isCustomYearRange(state), from: yearText(state.yearFrom), to: yearText(state.yearTo)} : {...form, open});
  }
  const range = customYearRange(form.from, form.to);
  const none = state.yearFrom === null && state.yearTo === null;
  return (
    <Sheet open={open} onClose={onClose} title={SEARCH_COPY.yearSheet}>
      <OptionList>
        <Option label={SEARCH_COPY.anyYear} checked={none} onPress={() => onYears(null, null)}/>
        {YEAR_PRESETS.map((preset) => (
          <Option
            key={preset.label}
            label={preset.label}
            checked={!form.custom && state.yearFrom === preset.from && state.yearTo === preset.to}
            onPress={() => onYears(preset.from, preset.to)}
          />
        ))}
        <Option label={SEARCH_COPY.customRange} checked={form.custom} onPress={() => setForm({...form, custom: !form.custom})}/>
      </OptionList>
      {form.custom ? (
        <View style={[styles.custom, {gap: theme.space.md, paddingTop: theme.space.sm}]}>
          <View style={[styles.fields, {gap: theme.space.md}]}>
            <View style={styles.field}>
              <TextField label={SEARCH_COPY.from} value={form.from} maxLength={YEAR_FIELD_LENGTH} onChangeText={(text) => setForm({...form, from: digits(text)})}/>
            </View>
            <View style={styles.field}>
              <TextField label={SEARCH_COPY.to} value={form.to} maxLength={YEAR_FIELD_LENGTH} onChangeText={(text) => setForm({...form, to: digits(text)})}/>
            </View>
          </View>
          <Button label={SEARCH_COPY.apply} variant="filled" disabled={range === null} onPress={() => {
            if (range !== null) onYears(range.from, range.to);
          }}/>
        </View>
      ) : null}
    </Sheet>
  );
}

function GenreSheet({open, onClose, state, genres, onGenre}: {open: boolean; onClose: () => void; state: SearchUrlState; genres: GenreOptions; onGenre: SearchSheetsProps['onGenre']}) {
  const theme = useTheme();
  const options = genresFor(genres.genres, browseType(state));
  let body: ReactNode;
  if (options.length > 0) {
    body = options.map((genre) => (
      <Option key={genre.id} label={genre.name} checked={state.genres.includes(genre.id)} onPress={() => onGenre(genre.id)}/>
    ));
  } else if (genres.status === 'error') {
    body = <ErrorState size="section" onRetry={genres.retry}/>;
  } else {
    body = (
      <View aria-busy style={{gap: theme.space.lg, padding: theme.space.lg}}>
        <Skeleton shape="text" width="60%" lines={6}/>
      </View>
    );
  }
  return (
    <Sheet open={open} onClose={onClose} title={SEARCH_COPY.genreSheet}>
      <OptionList>
        <Option label={SEARCH_COPY.anyGenre} checked={state.genres.length === 0} onPress={() => onGenre(null)}/>
        {body}
      </OptionList>
    </Sheet>
  );
}

export function SearchSheets({open, onClose, mode, state, genres, onType, onGenre, onYears, onRating, onSort}: SearchSheetsProps) {
  const selectedType = mode === 'browse' ? browseType(state) : state.type;
  return (
    <>
      <Sheet open={open === 'type'} onClose={onClose} title={SEARCH_COPY.typeSheet}>
        <OptionList>
          {TYPE_OPTIONS.map((option) => (
            <Option key={option.type} label={option.label} checked={selectedType === option.type} onPress={() => onType(option.type)}/>
          ))}
        </OptionList>
      </Sheet>
      <GenreSheet open={open === 'genre'} onClose={onClose} state={state} genres={genres} onGenre={onGenre}/>
      <YearSheet open={open === 'year'} onClose={onClose} state={state} onYears={onYears}/>
      <Sheet open={open === 'rating'} onClose={onClose} title={SEARCH_COPY.ratingSheet}>
        <OptionList>
          <Option label={SEARCH_COPY.anyRating} checked={state.ratingMin === null} onPress={() => onRating(null)}/>
          {RATING_OPTIONS.map((min) => (
            <Option key={min} label={ratingLabel(min) ?? ''} checked={state.ratingMin === min} onPress={() => onRating(min)}/>
          ))}
        </OptionList>
      </Sheet>
      <Sheet open={open === 'sort'} onClose={onClose} title={SEARCH_COPY.sortSheet}>
        <OptionList>
          {SORT_OPTIONS.map((option) => (
            <Option key={option.sort} label={option.label} checked={state.sort === option.sort} onPress={() => onSort(option.sort)}/>
          ))}
        </OptionList>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  custom: {alignItems: 'stretch'},
  fields: {flexDirection: 'row', flexWrap: 'wrap'},
  field: {flexGrow: 1, flexBasis: 120, minWidth: 0},
});
