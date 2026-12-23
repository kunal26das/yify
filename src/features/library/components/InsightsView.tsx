import {useEffect, useState} from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import type {DiaryInsights} from '@/core/domain/insights';
import {track} from '@/core/platform/telemetry/events';
import {Button} from '@/core/ui/components/Button';
import {Chip} from '@/core/ui/components/Chip';
import {EmptyState} from '@/core/ui/components/EmptyState';
import {Icon} from '@/core/ui/components/Icon';
import {ListItem} from '@/core/ui/components/ListItem';
import {MediaCard} from '@/core/ui/components/MediaCard';
import {SegmentedButton} from '@/core/ui/components/SegmentedButton';
import {Sheet} from '@/core/ui/components/Sheet';
import {Heading, Text} from '@/core/ui/components/Text';
import {VisuallyHidden} from '@/core/ui/components/VisuallyHidden';
import {useTheme} from '@/core/ui/theme/useTheme';
import {usePlus} from '@/features/monetization/public/plus';
import {useOpenMedia} from '@/features/title/public/useOpenMedia';
import {monthName} from '../diaryView';
import {useDiaryInsights} from '../hooks/useDiaryInsights';
import {emptyYear, INSIGHTS_LOCKED, monthBarLabel, SEE_PLUS, statTiles, titlesLabel} from '../insightsCopy';

export interface InsightsViewProps {
  access: 'full' | 'teaser';
  year: number | null;
  onYearChange: (year: number) => void;
}

export const MAX_SEGMENTED_YEARS = 3;
const BAR_HEIGHT = 96;
const BAR_WIDTH = 16;
const TOP_RATED_WIDTH = 112;

function YearPicker({years, year, onChange}: {years: readonly number[]; year: number; onChange: (year: number) => void}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  if (years.length <= 1) return null;
  if (years.length <= MAX_SEGMENTED_YEARS) {
    return (
      <SegmentedButton
        value={String(year)}
        options={years.map((option) => ({value: String(option), label: String(option)}))}
        onChange={(value) => onChange(Number(value))}
        accessibilityLabel="Year"
      />
    );
  }
  return (
    <>
      <View style={styles.action}>
        <Chip kind="dropdown" label="Year" value={String(year)} expanded={open} onPress={() => setOpen(true)}/>
      </View>
      <Sheet open={open} onClose={() => setOpen(false)} title="Year">
        <View style={{marginHorizontal: -theme.space.xl}}>
          {years.map((option) => (
            <ListItem
              key={option}
              headline={String(option)}
              trailing={{kind: 'check', checked: option === year}}
              onPress={() => {
                setOpen(false);
                onChange(option);
              }}
            />
          ))}
        </View>
      </Sheet>
    </>
  );
}

function Tiles({insights, access}: {insights: DiaryInsights; access: 'full' | 'teaser'}) {
  const theme = useTheme();
  return (
    <View style={[styles.tiles, {gap: theme.space.md}]}>
      {statTiles(insights, access).map((tile) => (
        <View
          key={tile.label}
          aria-label={tile.locked ? `${tile.label}: Plus` : undefined}
          style={[styles.tile, {gap: theme.space.xs, padding: theme.space.lg, borderRadius: theme.shape.medium, backgroundColor: tile.locked ? theme.colors.surfaceContainerHigh : theme.colors.surfaceContainerLow}]}
        >
          {tile.locked ? <Icon name="lock" size={24} color="onSurfaceVariant"/> : <Text variant="headlineSmall">{tile.value}</Text>}
          <Text variant="bodySmall" color="onSurfaceVariant">{tile.locked ? `${tile.label} · Plus` : tile.label}</Text>
        </View>
      ))}
    </View>
  );
}

function MonthBars({insights}: {insights: DiaryInsights}) {
  const theme = useTheme();
  const peak = Math.max(1, ...insights.months.map((item) => item.count));
  return (
    <View style={{gap: theme.space.sm}}>
      <Heading level={3} variant="titleMedium">By month</Heading>
      <View aria-hidden style={[styles.bars, {gap: theme.space.xs}]}>
        {insights.months.map((item) => (
          <View key={item.month} style={[styles.barColumn, {gap: theme.space.xs}]}>
            <View style={[styles.track, {height: BAR_HEIGHT, width: BAR_WIDTH, borderRadius: theme.shape.extraSmall, backgroundColor: theme.colors.surfaceContainerHigh}]}>
              <View style={{height: Math.round((item.count / peak) * BAR_HEIGHT), width: BAR_WIDTH, borderRadius: theme.shape.extraSmall, backgroundColor: theme.colors.primary}}/>
            </View>
            <Text variant="labelSmall" color="onSurfaceVariant">{monthName(item.month).slice(0, 1)}</Text>
          </View>
        ))}
      </View>
      <View role="table" aria-label="Titles watched by month">
        {insights.months.map((item) => (
          <View key={item.month} role="row">
            <View role="cell">
              <VisuallyHidden>{monthBarLabel(item.month, item.count)}</VisuallyHidden>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

function TopGenres({insights}: {insights: DiaryInsights}) {
  const theme = useTheme();
  if (insights.topGenres.length === 0) return null;
  return (
    <View style={{gap: theme.space.sm}}>
      <Heading level={3} variant="titleMedium">Top genres</Heading>
      <View role="list" style={{marginHorizontal: -theme.space.lg}}>
        {insights.topGenres.map((genre) => (
          <View role="listitem" key={genre.name}>
            <ListItem headline={genre.name} trailing={{kind: 'text', text: titlesLabel(genre.count)}}/>
          </View>
        ))}
      </View>
    </View>
  );
}

function TopRated({insights}: {insights: DiaryInsights}) {
  const theme = useTheme();
  const openMedia = useOpenMedia('library');
  if (insights.topRated.length === 0) return null;
  return (
    <View style={{gap: theme.space.sm}}>
      <Heading level={3} variant="titleMedium">Your highest rated</Heading>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: theme.space.md}}>
        {insights.topRated.map((title) => (
          <MediaCard key={title.key} item={{kind: 'entry', key: title.key, snapshot: title.snapshot}} width={TOP_RATED_WIDTH} surface="library" onOpen={openMedia}/>
        ))}
      </ScrollView>
    </View>
  );
}

export function InsightsView({access, year, onYearChange}: InsightsViewProps) {
  const theme = useTheme();
  const plus = usePlus();
  const {insights, years} = useDiaryInsights('year', {year, facts: access === 'full'});
  const shownYear = insights?.year ?? null;
  useEffect(() => {
    if (shownYear === null) return;
    track({name: 'insights_view', params: {plus: access === 'full' ? 1 : 0, period: 'year'}});
  }, [access, shownYear]);
  const columnStyle = [styles.column, {gap: theme.space.xl, paddingBottom: theme.space.xl}];
  const heading = <Heading level={2} variant="titleLarge">Insights</Heading>;
  if (insights === null) return <View style={columnStyle}>{heading}</View>;
  const pickerYears = years.includes(insights.year) ? years : [insights.year, ...years].sort((a, b) => b - a);
  return (
    <View style={columnStyle}>
      {heading}
      <YearPicker years={pickerYears} year={insights.year} onChange={onYearChange}/>
      {insights.watches === 0 ? (
        <EmptyState icon="calendar_month" title={emptyYear(insights.year)} size="section"/>
      ) : (
        <>
          <Tiles insights={insights} access={access}/>
          {access === 'full' ? (
            <>
              <MonthBars insights={insights}/>
              <TopGenres insights={insights}/>
              <TopRated insights={insights}/>
            </>
          ) : (
            <View style={{gap: theme.space.md}}>
              <Text variant="bodyMedium" color="onSurfaceVariant">{INSIGHTS_LOCKED}</Text>
              <View style={styles.action}>
                <Button label={SEE_PLUS} onPress={() => plus.openPaywall('insights')}/>
              </View>
            </View>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  column: {alignSelf: 'stretch'},
  tiles: {flexDirection: 'row', flexWrap: 'wrap'},
  tile: {minWidth: 140, flexGrow: 1, flexBasis: 140},
  bars: {flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between'},
  barColumn: {alignItems: 'center'},
  track: {justifyContent: 'flex-end', overflow: 'hidden'},
  action: {alignItems: 'flex-start'},
});
