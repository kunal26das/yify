import {StyleSheet, View} from 'react-native';
import {Button} from '@/core/ui/components/Button';
import {Chip} from '@/core/ui/components/Chip';
import {SectionHeader} from '@/core/ui/components/SectionHeader';
import {useTheme} from '@/core/ui/theme/useTheme';
import {SEARCH_COPY} from '../copy';
import {useGutterStyle} from '../platform/gutter';

export interface RecentSearchesProps {
  recent: readonly string[];
  onSelect: (term: string) => void;
  onRemove: (term: string) => void;
  onClear: () => void;
}

export function RecentSearches({recent, onSelect, onRemove, onClear}: RecentSearchesProps) {
  const theme = useTheme();
  const gutter = useGutterStyle();
  if (recent.length === 0) return null;
  return (
    <View style={{paddingBottom: theme.space.sm}}>
      <View style={gutter}>
        <SectionHeader title={SEARCH_COPY.recent} trailing={<Button variant="text" label={SEARCH_COPY.clearAll} onPress={onClear}/>}/>
      </View>
      <View role="list" style={[gutter, styles.wrap, {gap: theme.space.sm, paddingVertical: theme.space.sm}]}>
        {recent.map((term) => (
          <View role="listitem" key={term}>
            <Chip kind="input" label={term} onPress={() => onSelect(term)} onRemove={() => onRemove(term)}/>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {flexDirection: 'row', flexWrap: 'wrap'},
});
