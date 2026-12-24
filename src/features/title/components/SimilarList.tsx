import type {JSX} from 'react';
import {useId} from 'react';
import {StyleSheet, View} from 'react-native';
import type {TitleSummary} from '@/core/domain/title';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {MediaCard} from '@/core/ui/components/MediaCard';
import {railGutter} from '@/core/ui/components/Rail';
import {SectionHeader} from '@/core/ui/components/SectionHeader';
import type {WindowClass} from '@/core/ui/layout/windowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {ASIDE_SIMILAR_LIMIT, TITLE_COPY} from '../titleModel';

export interface SimilarListProps {
  titles: readonly TitleSummary[];
  windowClass: WindowClass;
  onOpen: (item: MediaCardItem) => void;
}

export function SimilarList({titles, windowClass, onOpen}: SimilarListProps): JSX.Element | null {
  const theme = useTheme();
  const headingId = useId();
  if (titles.length === 0) return null;
  return (
    <View role="region" aria-labelledby={headingId} style={[styles.section, {gap: theme.space.xs}, railGutter(theme.layout.gutter[windowClass])]}>
      <SectionHeader title={TITLE_COPY.moreLikeThis} nativeID={headingId}/>
      <View role="list">
        {titles.slice(0, ASIDE_SIMILAR_LIMIT).map((title) => (
          <View role="listitem" key={title.key}>
            <MediaCard item={{kind: 'title', title}} variant="row" width="100%" surface="similar" onOpen={onOpen}/>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({section: {alignSelf: 'stretch'}});
