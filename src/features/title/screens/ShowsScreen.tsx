import type {JSX} from 'react';
import {staticPageTitle} from '@/core/config/seo';
import {searchHref} from '@/core/navigation/hrefs';
import {EmptyState} from '@/core/ui/components/EmptyState';
import {PosterGrid} from '@/core/ui/components/PosterGrid';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {useShowCards, useShows} from '../hooks/useShows';
import {useOpenMedia} from '../public/useOpenMedia';
import {SHOWS_COPY} from '../showsModel';

function ShowsState({title, body, onRetry}: {title: string; body: string; onRetry: () => void}): JSX.Element {
  return (
    <EmptyState
      icon="tv"
      title={title}
      body={body}
      primary={{label: SHOWS_COPY.retry, onPress: onRetry}}
      secondary={{label: SHOWS_COPY.browseMovies, href: searchHref({})}}
    />
  );
}

export function ShowsScreen(): JSX.Element {
  const view = useShows();
  const cards = useShowCards(view.shows);
  const openMedia = useOpenMedia('other');
  return (
    <ScreenScaffold title={SHOWS_COPY.screen} documentTitle={staticPageTitle('shows')} topBar={<TopAppBar variant="small" title={SHOWS_COPY.screen} back/>}>
      {view.status === 'unavailable' ? (
        <ShowsState title={SHOWS_COPY.unavailableTitle} body={SHOWS_COPY.unavailableBody} onRetry={view.retry}/>
      ) : (
        <PosterGrid
          items={cards.items}
          surface="other"
          status={view.status === 'loading' ? 'loading' : view.loadMoreFailed ? 'error' : 'ready'}
          hasMore={view.hasMore}
          loadingMore={view.loadingMore}
          onLoadMore={view.loadMore}
          onRetry={view.retry}
          onOpen={openMedia}
          empty={<ShowsState title={SHOWS_COPY.emptyTitle} body={SHOWS_COPY.emptyBody} onRetry={view.retry}/>}
          subtitleFor={cards.subtitleFor}
          onItemsSeen={cards.onItemsSeen}
        />
      )}
    </ScreenScaffold>
  );
}
