import {useQuery} from '@tanstack/react-query';
import {ApiError} from '@/core/api/errors';
import type {PersonKey} from '@/core/domain/keys';
import type {PersonDetails} from '@/core/domain/person';
import {personQueryOptions} from '@/core/query/options';

export type PersonStatus = 'loading' | 'ready' | 'not_found' | 'error' | 'offline';

export interface PersonView {
  person: PersonDetails | null;
  status: PersonStatus;
  retry(): void;
}

export function personStatus(query: {data: unknown; isError: boolean; isPaused: boolean; error: unknown}): PersonStatus {
  if (query.data !== undefined) return 'ready';
  if (query.isError) return query.error instanceof ApiError && query.error.status === 404 ? 'not_found' : 'error';
  return query.isPaused ? 'offline' : 'loading';
}

export function usePerson(key: PersonKey, initialData: PersonDetails | null = null): PersonView {
  const seed = initialData !== null && initialData.key === key ? initialData : undefined;
  const query = useQuery({...personQueryOptions(key), initialData: seed});
  return {
    person: query.data ?? null,
    status: personStatus(query),
    retry: () => {
      void query.refetch();
    },
  };
}
