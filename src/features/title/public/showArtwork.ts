import {useQueries} from '@tanstack/react-query';
import {useCallback, useMemo} from 'react';
import type {FindResponse, TitleArtwork} from '@/core/domain/api';
import type {ShowDetails, ShowSummary} from '@/core/domain/catalog';
import type {TitleSummary} from '@/core/domain/title';
import {findQueryOptions} from '@/core/query/options';

export const UNTITLED_SHOW = 'Untitled show';

const ID_SEPARATOR = ' ';

export function useShowArtwork(imdbIds: readonly string[]): ReadonlyMap<string, TitleArtwork> {
  const signature = imdbIds.join(ID_SEPARATOR);
  const ids = useMemo(() => (signature === '' ? [] : signature.split(ID_SEPARATOR)), [signature]);
  const combine = useCallback((results: readonly {data?: FindResponse}[]) => {
    const artwork = new Map<string, TitleArtwork>();
    results.forEach((result, index) => {
      if (result.data !== undefined) artwork.set(ids[index], result.data.artwork);
    });
    return artwork;
  }, [ids]);
  return useQueries({
    queries: ids.map((imdbId) => ({...findQueryOptions(imdbId), retry: false})),
    combine,
  });
}

export function showName(show: Pick<ShowDetails, 'title'>, artwork: TitleArtwork | null): string {
  return artwork?.title || show.title || UNTITLED_SHOW;
}

export function showTitleSummary(show: ShowSummary | ShowDetails, artwork: TitleArtwork | null): TitleSummary {
  const title = showName(show, artwork);
  return {
    key: show.key,
    type: 'tv',
    id: show.id,
    slug: show.slug,
    title,
    originalTitle: show.title ?? title,
    year: null,
    releaseDate: null,
    overview: artwork?.overview ?? '',
    posterPath: artwork?.posterPath ?? show.thumbnailPath,
    backdropPath: artwork?.backdropPath ?? null,
    rating: artwork?.rating ?? null,
    voteCount: null,
    genres: [],
    originalLanguage: '',
  };
}
