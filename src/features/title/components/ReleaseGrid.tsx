import type {JSX} from 'react';
import {useId, useState} from 'react';
import type {LayoutChangeEvent} from 'react-native';
import {StyleSheet, View} from 'react-native';
import type {Release} from '@/core/domain/catalog';
import {railGutter} from '@/core/ui/components/Rail';
import {SectionHeader} from '@/core/ui/components/SectionHeader';
import {Tag} from '@/core/ui/components/Tag';
import {Text} from '@/core/ui/components/Text';
import {Touchable} from '@/core/ui/components/Touchable';
import type {WindowClass} from '@/core/ui/layout/windowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import type {NoticeRelease} from '../titleModel';
import {movieNotice, releaseCardLabel, swarmLine, TITLE_COPY} from '../titleModel';

export interface ReleaseGridProps {
  releases: readonly Release[];
  windowClass: WindowClass;
  onOpen: (release: NoticeRelease) => void;
}

export const RELEASE_CARD_MIN_WIDTH = 232;

export function releaseColumns(width: number, gap: number): number {
  return Math.max(1, Math.floor((width + gap) / (RELEASE_CARD_MIN_WIDTH + gap)));
}

function ReleaseCard({release, width, onOpen}: {release: NoticeRelease; width: number | null; onOpen: () => void}) {
  const theme = useTheme();
  return (
    <Touchable
      role="button"
      aria-label={releaseCardLabel(release)}
      onPress={onOpen}
      shape="medium"
      style={[
        width === null ? styles.flexible : {width},
        {gap: theme.space.sm, padding: theme.space.md, borderRadius: theme.shape.medium, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surfaceContainerLow},
      ]}
    >
      <View style={[styles.row, {gap: theme.space.sm}]} aria-hidden>
        <Tag label={release.quality}/>
        <Text variant="labelLarge" numberOfLines={1} style={[styles.grow, styles.capitalized]}>{release.label}</Text>
      </View>
      <Text variant="bodySmall" color="onSurfaceVariant" numberOfLines={1} aria-hidden>
        {[release.size, swarmLine(release.seeds, release.peers)].filter((part) => part !== '').join(' · ')}
      </Text>
    </Touchable>
  );
}

export function ReleaseGrid({releases, windowClass, onOpen}: ReleaseGridProps): JSX.Element | null {
  const theme = useTheme();
  const headerId = useId();
  const [width, setWidth] = useState<number | null>(null);
  if (releases.length === 0) return null;
  const gap = theme.space.sm;
  const columns = width === null ? null : releaseColumns(width, gap);
  const cardWidth = width === null || columns === null ? null : Math.floor((width - gap * (columns - 1)) / columns);
  const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);
  return (
    <View role="region" aria-labelledby={headerId} style={[styles.region, {gap: theme.space.sm}, railGutter(theme.layout.gutter[windowClass])]}>
      <SectionHeader title={TITLE_COPY.qualities} nativeID={headerId}/>
      <View role="list" onLayout={onLayout} style={[styles.grid, {gap}]}>
        {releases.map((release, index) => {
          const notice = movieNotice(release);
          return (
            <View role="listitem" key={`${release.quality}-${release.type}-${release.size}-${index}`} style={cardWidth === null ? styles.flexible : null}>
              <ReleaseCard release={notice} width={cardWidth} onOpen={() => onOpen(notice)}/>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  region: {alignSelf: 'stretch'},
  grid: {flexDirection: 'row', flexWrap: 'wrap'},
  row: {flexDirection: 'row', alignItems: 'center'},
  grow: {flex: 1, minWidth: 0},
  capitalized: {textTransform: 'capitalize'},
  flexible: {flexBasis: RELEASE_CARD_MIN_WIDTH, flexGrow: 1},
});
