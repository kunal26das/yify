import type {ReactNode, Ref} from 'react';
import {FlatList, View} from 'react-native';
import type {PersonSummary} from '@/core/domain/person';
import type {SearchResult} from '@/core/domain/search';
import type {MediaCardItem} from '@/core/navigation/hrefs';
import {Button} from '@/core/ui/components/Button';
import {ErrorState} from '@/core/ui/components/ErrorState';
import {MediaCard} from '@/core/ui/components/MediaCard';
import {useTheme} from '@/core/ui/theme/useTheme';
import {SEARCH_COPY} from '../copy';
import {searchResultKey} from '../hooks/useSearchResults';
import {useGutterStyle} from '../platform/gutter';
import type {ResultsState} from '../results';
import {PersonRow} from './PersonRow';
import {RowSkeletons} from './ResultStates';

export interface ResultRowsProps {
  results: ResultsState<SearchResult>;
  header: ReactNode;
  empty: ReactNode;
  watched: ReadonlySet<string>;
  onOpenTitle: (item: MediaCardItem) => void;
  onOpenPerson: (person: PersonSummary, href: string) => void;
  scrollRef: Ref<FlatList<SearchResult>>;
}

const INITIAL_SKELETONS = 6;
const MORE_SKELETONS = 2;

function Footer({results}: {results: ResultsState<SearchResult>}) {
  const theme = useTheme();
  const gutter = useGutterStyle();
  if (results.items.length === 0) return null;
  if (results.loadingMore) return <RowSkeletons count={MORE_SKELETONS} label={false}/>;
  if (results.loadMoreFailed) return <View style={gutter}><ErrorState size="inline" title={SEARCH_COPY.loadMoreError} onRetry={results.retry}/></View>;
  if (!results.hasMore) return null;
  return (
    <View style={[gutter, {paddingTop: theme.space.lg}]}>
      <Button label={SEARCH_COPY.loadMore} variant="outlined" fullWidth onPress={results.loadMore}/>
    </View>
  );
}

export function ResultRows({results, header, empty, watched, onOpenTitle, onOpenPerson, scrollRef}: ResultRowsProps) {
  const theme = useTheme();
  const gutter = useGutterStyle();
  return (
    <View dataSet={{searchResults: ''}} style={{flex: 1}}>
      <FlatList
        ref={scrollRef}
        data={results.items}
        keyExtractor={searchResultKey}
        role="list"
        aria-busy={results.placeholder || results.status === 'loading'}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onEndReachedThreshold={0.6}
        onEndReached={results.loadMore}
        ListHeaderComponent={<View>{header}</View>}
        ListEmptyComponent={<View>{results.status === 'loading' ? <RowSkeletons count={INITIAL_SKELETONS}/> : empty}</View>}
        ListFooterComponent={<Footer results={results}/>}
        contentContainerStyle={{paddingBottom: theme.space.xxl}}
        renderItem={({item}) => (
          <View role="listitem" style={gutter}>
            {item.kind === 'title' ? (
              <MediaCard
                item={{kind: 'title', title: item.title}}
                variant="row"
                width="100%"
                surface="search"
                showType
                watched={watched.has(item.title.key)}
                onOpen={onOpenTitle}
              />
            ) : (
              <View style={{marginHorizontal: -theme.space.lg}}>
                <PersonRow person={item.person} onOpen={onOpenPerson}/>
              </View>
            )}
          </View>
        )}
      />
    </View>
  );
}
