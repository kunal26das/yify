import {skipToken, useQueries} from '@tanstack/react-query';
import type {CatalogHeroItem, MovieTitle} from '@/core/domain/catalog';
import {movieQueryOptions} from '@/core/query/options';

export function useFeaturedDetails(heroes: readonly CatalogHeroItem[], active: number | null): readonly (MovieTitle | null)[] {
  return useQueries({
    queries: heroes.map((hero, index) => {
      const options = movieQueryOptions(hero.key);
      return {...options, queryFn: index === active ? options.queryFn : skipToken, retryOnMount: false};
    }),
    combine: (results) => results.map((result) => result.data ?? null),
  });
}
