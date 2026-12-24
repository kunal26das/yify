import {useQuery} from '@tanstack/react-query';
import type {Release} from '@/core/domain/catalog';
import type {TitleKey} from '@/core/domain/keys';
import {parseTitleKey} from '@/core/domain/keys';
import {releasesQueryOptions} from '@/core/query/options';
import {useHydrated} from '@/core/ui/layout/useWindowClass';

const NO_RELEASES: readonly Release[] = [];

export function useReleases(key: TitleKey): readonly Release[] {
  const hydrated = useHydrated();
  const movie = parseTitleKey(key)?.type === 'movie';
  const query = useQuery({...releasesQueryOptions(key), enabled: hydrated && movie});
  return query.data?.releases ?? NO_RELEASES;
}
