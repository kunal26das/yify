import {useState} from 'react';
import {ScrollView, View} from 'react-native';
import {staticPageTitle} from '@/core/config/seo';
import type {CatalogFilters} from '@/core/domain/catalog';
import {DEFAULT_CATALOG_FILTERS, sameFilters} from '@/core/domain/catalog';
import type {Preferences} from '@/core/domain/preferences';
import {Button} from '@/core/ui/components/Button';
import {ListItem} from '@/core/ui/components/ListItem';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {Sheet} from '@/core/ui/components/Sheet';
import {Text} from '@/core/ui/components/Text';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {useTheme} from '@/core/ui/theme/useTheme';
import type {BrowseField, BrowseOption} from '../browseDefaults';
import {
  BROWSE_COPY, BROWSE_FIELDS, fieldTitle, fieldValueLabel, GENRE_CHOICES, ORDER_CHOICES, QUALITY_CHOICES, RATING_CHOICES, SORT_CHOICES,
} from '../browseDefaults';
import {setPreference, usePreferences} from '../public/preferences';

function selectBrowseDefaults(preferences: Preferences): CatalogFilters {
  return preferences.browseDefaults;
}

function Choices<T>({options, value, onSelect}: {options: readonly BrowseOption<T>[]; value: T; onSelect: (value: T) => void}) {
  const theme = useTheme();
  return (
    <View style={{marginHorizontal: -theme.space.xl}}>
      {options.map((option) => (
        <ListItem key={option.label} headline={option.label} trailing={{kind: 'check', checked: Object.is(option.value, value)}} onPress={() => onSelect(option.value)}/>
      ))}
    </View>
  );
}

function FieldChoices({field, filters, onChange}: {field: BrowseField; filters: CatalogFilters; onChange: (next: CatalogFilters) => void}) {
  if (field === 'sort') return <Choices options={SORT_CHOICES} value={filters.sort} onSelect={(sort) => onChange({...filters, sort})}/>;
  if (field === 'order') return <Choices options={ORDER_CHOICES} value={filters.order} onSelect={(order) => onChange({...filters, order})}/>;
  if (field === 'quality') return <Choices options={QUALITY_CHOICES} value={filters.quality} onSelect={(quality) => onChange({...filters, quality})}/>;
  if (field === 'genre') return <Choices options={GENRE_CHOICES} value={filters.genre} onSelect={(genre) => onChange({...filters, genre})}/>;
  return <Choices options={RATING_CHOICES} value={filters.minimumRating} onSelect={(minimumRating) => onChange({...filters, minimumRating})}/>;
}

export function BrowseDefaultsScreen() {
  const theme = useTheme();
  const filters = usePreferences(selectBrowseDefaults, sameFilters);
  const [open, setOpen] = useState<BrowseField | null>(null);
  const save = (next: CatalogFilters) => {
    setOpen(null);
    setPreference('browseDefaults', next);
  };
  return (
    <ScreenScaffold title={BROWSE_COPY.screen} documentTitle={staticPageTitle('browse')} width="reading" topBar={<TopAppBar variant="small" title={BROWSE_COPY.screen} back/>}>
      <ScrollView contentContainerStyle={{paddingBottom: theme.space.xl}}>
        <View style={{paddingHorizontal: theme.space.lg, paddingVertical: theme.space.md}}>
          <Text variant="bodyMedium" color="onSurfaceVariant">{BROWSE_COPY.intro}</Text>
        </View>
        {BROWSE_FIELDS.map((field) => (
          <ListItem key={field} headline={fieldTitle(field)} supporting={fieldValueLabel(field, filters)} trailing={{kind: 'chevron'}} onPress={() => setOpen(field)}/>
        ))}
        <View style={{paddingHorizontal: theme.space.lg, paddingTop: theme.space.lg, alignItems: 'flex-start'}}>
          <Button variant="text" label={BROWSE_COPY.reset} disabled={sameFilters(filters, DEFAULT_CATALOG_FILTERS)} onPress={() => save(DEFAULT_CATALOG_FILTERS)}/>
        </View>
      </ScrollView>
      {BROWSE_FIELDS.map((field) => (
        <Sheet key={field} open={open === field} onClose={() => setOpen(null)} title={fieldTitle(field)}>
          <FieldChoices field={field} filters={filters} onChange={save}/>
        </Sheet>
      ))}
    </ScreenScaffold>
  );
}
