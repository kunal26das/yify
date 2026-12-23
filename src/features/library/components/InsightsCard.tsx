import {StyleSheet, View} from 'react-native';
import {Badge, PLUS_BADGE_LABEL} from '@/core/ui/components/Badge';
import {Button} from '@/core/ui/components/Button';
import {Icon} from '@/core/ui/components/Icon';
import {Text} from '@/core/ui/components/Text';
import {useTheme} from '@/core/ui/theme/useTheme';
import {usePlus} from '@/features/monetization/public/plus';
import {useDiaryInsights} from '../hooks/useDiaryInsights';
import {formatAverage, formatHours, INSIGHTS_LOCKED, loggedInYear, SEE_INSIGHTS, SEE_PLUS, yearSoFar} from '../insightsCopy';
import {clock} from '../stores/clock';

export interface InsightsCardProps {
  access: 'full' | 'teaser';
  onOpenInsights: () => void;
}

function Stat({value, label}: {value: string; label: string}) {
  return (
    <View style={styles.stat}>
      <Text variant="titleLarge">{value}</Text>
      <Text variant="bodySmall" color="onSurfaceVariant">{label}</Text>
    </View>
  );
}

export function InsightsCard({access, onOpenInsights}: InsightsCardProps) {
  const theme = useTheme();
  const plus = usePlus();
  const year = new Date(clock.now()).getFullYear();
  const {insights} = useDiaryInsights('year', {year, facts: access === 'full'});
  if (insights === null) return null;
  return (
    <View style={[styles.card, {gap: theme.space.md, padding: theme.space.lg, borderRadius: theme.shape.large, backgroundColor: theme.colors.surfaceContainerLow}]}>
      {access === 'full' ? (
        <>
          <Text variant="titleMedium">{yearSoFar(year)}</Text>
          <View style={[styles.stats, {gap: theme.space.lg}]}>
            <Stat value={insights.watches.toLocaleString('en-US')} label="Titles"/>
            <Stat value={formatHours(insights.knownRuntimeMinutes)} label="Hours"/>
            <Stat value={formatAverage(insights.averageRating)} label="Avg rating"/>
          </View>
          <View style={styles.action}>
            <Button label={SEE_INSIGHTS} variant="text" trailingIcon="chevron_right" onPress={onOpenInsights}/>
          </View>
        </>
      ) : (
        <>
          <Text variant="titleMedium">{loggedInYear(insights.watches, year)}</Text>
          <View style={[styles.locked, {gap: theme.space.sm}]}>
            <Icon name="lock" size={20} color="onSurfaceVariant"/>
            <Text variant="bodyMedium" color="onSurfaceVariant" style={styles.grow}>{INSIGHTS_LOCKED}</Text>
            <Badge size="small" tone="plus" label={PLUS_BADGE_LABEL}/>
          </View>
          <View style={styles.action}>
            <Button label={SEE_PLUS} variant="tonal" onPress={() => plus.openPaywall('insights')}/>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {alignSelf: 'stretch'},
  stats: {flexDirection: 'row', flexWrap: 'wrap'},
  stat: {minWidth: 72},
  locked: {flexDirection: 'row', alignItems: 'center'},
  grow: {flex: 1},
  action: {alignItems: 'flex-start'},
});
