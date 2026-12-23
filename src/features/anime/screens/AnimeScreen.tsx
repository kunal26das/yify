import type {UseQueryResult} from '@tanstack/react-query';
import {Redirect} from 'expo-router';
import {useMemo, useState} from 'react';
import {ActivityIndicator, FlatList, RefreshControl, ScrollView, StyleSheet, View} from 'react-native';
import type {AnimeQuery} from '@/core/api/endpoints';
import {staticPageTitle} from '@/core/config/seo';
import type {AnimeResponse} from '@/core/domain/catalog';
import {Button} from '@/core/ui/components/Button';
import {Chip} from '@/core/ui/components/Chip';
import {EmptyState} from '@/core/ui/components/EmptyState';
import {ErrorState} from '@/core/ui/components/ErrorState';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {SearchField} from '@/core/ui/components/SearchField';
import {Heading, Text} from '@/core/ui/components/Text';
import type {TopAppBarAction} from '@/core/ui/components/TopAppBar';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {useWindowClass} from '@/core/ui/layout/useWindowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import type {AnimeFilter, AnimeItem, AnimeListState} from '../animeModel';
import {ANIME_COPY, ANIME_FILTERS, ANIME_QUERY_MAX_LENGTH, animeItems, filterCategory, normalizeAnimeQuery, searchedFor} from '../animeModel';
import {isAccessRefusal} from '../animeQueries';
import {AnimeReleaseRow} from '../components/AnimeReleaseRow';
import {useAnimeReleases} from '../hooks/useAnimeReleases';
import {useAnimeAccess} from '../public/access';

interface FeedProps {
  releases: UseQueryResult<AnimeResponse, unknown>;
  filter: AnimeFilter;
  query: string;
  onFilter(filter: AnimeFilter): void;
  onSearch(query: string): void;
  onRefresh(): void;
}

function AccessChecking() {
  const theme = useTheme();
  return (
    <View style={[styles.center, {gap: theme.space.md, padding: theme.space.xl}]} aria-busy>
      <ActivityIndicator color={theme.colors.primary}/>
      <Text variant="bodyMedium" color="onSurfaceVariant">{ANIME_COPY.checking}</Text>
    </View>
  );
}

function AnimeFeed({releases, filter, query, onFilter, onSearch, onRefresh}: FeedProps) {
  const theme = useTheme();
  const windowClass = useWindowClass() ?? 'compact';
  const gutter = theme.layout.gutter[windowClass];
  const [draft, setDraft] = useState(query);
  const submit = (text: string) => {
    const next = normalizeAnimeQuery(text);
    setDraft(next);
    onSearch(next);
  };
  const changeDraft = (text: string) => {
    setDraft(text);
    if (text.length === 0) onSearch('');
  };
  const state: AnimeListState = releases.data !== undefined ? 'ready' : releases.isError ? 'unavailable' : 'loading';
  const items = animeItems({state, releases: releases.data?.releases ?? [], refreshFailed: releases.isError && releases.data !== undefined});

  const renderItem = ({item}: {item: AnimeItem}) => {
    switch (item.type) {
      case 'banner':
        return (
          <View
            role="alert"
            style={[styles.banner, {gap: theme.space.sm, marginTop: theme.space.sm, paddingLeft: theme.space.md, paddingRight: theme.space.xs, paddingVertical: theme.space.xs, borderRadius: theme.shape.medium, backgroundColor: theme.colors.secondaryContainer}]}
          >
            <Text variant="bodyMedium" color="onSecondaryContainer" style={styles.grow}>{ANIME_COPY.refreshFailed}</Text>
            <Button variant="text" label={ANIME_COPY.retry} onPress={onRefresh}/>
          </View>
        );
      case 'loading':
        return (
          <View style={[styles.center, {gap: theme.space.md, paddingVertical: theme.space.xxxl}]} aria-busy>
            <ActivityIndicator color={theme.colors.primary}/>
            <Text variant="bodyMedium" color="onSurfaceVariant">{ANIME_COPY.loading}</Text>
          </View>
        );
      case 'unavailable':
        return <ErrorState title={ANIME_COPY.unavailable} body={ANIME_COPY.unavailableBody} onRetry={onRefresh} size="section"/>;
      case 'empty':
        return <EmptyState icon="search" title={ANIME_COPY.empty} body={query ? ANIME_COPY.emptySearch : ANIME_COPY.emptyFeed} size="section"/>;
      case 'release':
        return <AnimeReleaseRow release={item.release}/>;
      case 'footer':
        return <Text variant="bodySmall" color="onSurfaceVariant" style={{paddingVertical: theme.space.md}}>{item.text}</Text>;
    }
  };

  return (
    <View style={styles.grow}>
      <View style={{gap: theme.space.md, paddingHorizontal: gutter, paddingTop: theme.space.sm}}>
        <SearchField variant="header" value={draft} onChangeText={changeDraft} onSubmit={submit} placeholder={ANIME_COPY.search} maxLength={ANIME_QUERY_MAX_LENGTH}/>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          aria-label={ANIME_COPY.categories}
          contentContainerStyle={{gap: theme.space.sm}}
        >
          {ANIME_FILTERS.map((option) => (
            <Chip key={option.value} kind="filter" label={option.label} selected={filter === option.value} onPress={() => onFilter(option.value)}/>
          ))}
        </ScrollView>
        <View>
          <Heading level={2} variant="titleMedium">{query ? ANIME_COPY.results : ANIME_COPY.recent}</Heading>
          <Text variant="bodySmall" color="onSurfaceVariant">{query ? searchedFor(query) : ANIME_COPY.recentBody}</Text>
        </View>
      </View>
      <FlatList
        data={items}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        initialNumToRender={12}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={(
          <RefreshControl
            refreshing={releases.isRefetching}
            onRefresh={onRefresh}
            colors={[theme.colors.primary]}
            tintColor={theme.colors.primary}
            progressBackgroundColor={theme.colors.surfaceContainerHigh}
          />
        )}
        contentContainerStyle={[styles.content, {paddingHorizontal: gutter, paddingBottom: theme.space.xl}]}
      />
    </View>
  );
}

export function AnimeScreen() {
  const access = useAnimeAccess();
  const [filter, setFilter] = useState<AnimeFilter>('all');
  const [query, setQuery] = useState('');
  const request: AnimeQuery = useMemo(() => ({category: filterCategory(filter), query}), [filter, query]);
  const allowed = access.status === 'allowed';
  const releases = useAnimeReleases(request, allowed);
  if (access.status === 'denied' || (releases.isError && isAccessRefusal(releases.error))) return <Redirect href="/"/>;
  const refresh = () => {
    void releases.refetch();
  };
  const actions: TopAppBarAction[] = allowed ? [{icon: 'refresh', label: ANIME_COPY.refresh, onPress: refresh}] : [];
  let body;
  if (allowed) {
    body = <AnimeFeed releases={releases} filter={filter} query={query} onFilter={setFilter} onSearch={setQuery} onRefresh={refresh}/>;
  } else if (access.status === 'unavailable') {
    body = <ErrorState title={ANIME_COPY.accessUnavailable} body={ANIME_COPY.accessUnavailableBody} onRetry={access.retry}/>;
  } else {
    body = <AccessChecking/>;
  }
  return (
    <ScreenScaffold
      title={ANIME_COPY.title}
      documentTitle={staticPageTitle('anime')}
      width="reading"
      topBar={<TopAppBar variant="small" title={ANIME_COPY.title} back actions={actions}/>}
    >
      {body}
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  grow: {flex: 1, minWidth: 0},
  center: {flex: 1, alignItems: 'center', justifyContent: 'center'},
  banner: {flexDirection: 'row', alignItems: 'center'},
  content: {flexGrow: 1},
});
