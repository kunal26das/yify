import {useQueries} from '@tanstack/react-query';
import type {TitleArtwork} from '@/core/domain/api';
import type {ShowDetails, ShowSummary} from '@/core/domain/catalog';
import type {TitleSummary} from '@/core/domain/title';
import {findQueryOptions} from '@/core/query/options';

export const UNTITLED_SHOW = 'Untitled show';

export function useShowArtwork(imdbIds: readonly string[]): ReadonlyMap<string, TitleArtwork> {
  return useQueries({
    queries: imdbIds.map((imdbId) => ({...findQueryOptions(imdbId), retry: false})),
    combine: (results) => {
      const artwork = new Map<string, TitleArtwork>();
      results.forEach((result, index) => {
        if (result.data !== undefined) artwork.set(imdbIds[index], result.data.artwork);
      });
      return artwork;
    },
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
