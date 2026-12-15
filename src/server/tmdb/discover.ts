import type {MediaType} from '@/core/domain/keys';
import type {OfferType} from '@/core/domain/providers';
import type {DiscoverParams} from '@/core/domain/search';
import {DEFAULT_SEARCH_URL_STATE} from '@/core/domain/search';

const MONETIZATION: Readonly<Record<OfferType, string>> = {stream: 'flatrate', free: 'free', ads: 'ads', rent: 'rent', buy: 'buy'};

export function defaultDiscoverParams(type: MediaType): DiscoverParams {
  return {
    type,
    genres: [],
    providers: [],
    monetization: [],
    region: null,
    sort: DEFAULT_SEARCH_URL_STATE.sort,
    yearFrom: null,
    yearTo: null,
    ratingMin: null,
    language: null,
  };
}

export function discoverQuery(params: DiscoverParams, page: number, today: string): Record<string, string> {
  const dateField = params.type === 'movie' ? 'primary_release_date' : 'first_air_date';
  const query: Record<string, string> = {page: String(page)};
  if (params.genres.length > 0) query.with_genres = params.genres.join('|');
  if ((params.providers.length > 0 || params.monetization.length > 0) && params.region !== null) query.watch_region = params.region;
  if (params.providers.length > 0) {
    query.with_watch_providers = params.providers.join('|');
    query.with_watch_monetization_types = 'flatrate|free|ads';
  }
  if (params.monetization.length > 0) {
    query.with_watch_monetization_types = params.monetization.map((offer) => MONETIZATION[offer]).join('|');
  }
  switch (params.sort) {
    case 'popular':
      query.sort_by = 'popularity.desc';
      break;
    case 'rating':
      query.sort_by = 'vote_average.desc';
      query['vote_count.gte'] = '200';
      break;
    case 'release':
      query.sort_by = `${dateField}.desc`;
      query[`${dateField}.lte`] = today;
      break;
    case 'title':
      query.sort_by = params.type === 'movie' ? 'title.asc' : 'name.asc';
      break;
  }
  if (params.yearFrom !== null) query[`${dateField}.gte`] = `${params.yearFrom}-01-01`;
  if (params.yearTo !== null) {
    const end = `${params.yearTo}-12-31`;
    query[`${dateField}.lte`] = params.sort === 'release' && today < end ? today : end;
  }
  if (params.ratingMin !== null) {
    query['vote_average.gte'] = String(params.ratingMin);
    query['vote_count.gte'] = params.sort === 'rating' ? '200' : '50';
  }
  if (params.language !== null) query.with_original_language = params.language;
  return query;
}
