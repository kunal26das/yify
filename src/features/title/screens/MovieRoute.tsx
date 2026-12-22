import {useLocalSearchParams} from 'expo-router';
import type {JSX} from 'react';
import type {MovieTitle} from '@/core/domain/catalog';
import {NotFoundPage} from '../components/PageStates';
import {routeTitleKey, TITLE_COPY} from '../titleModel';
import {MovieScreen} from './TitleScreen';

export function MovieRoute({initialData = null}: {initialData?: MovieTitle | null}): JSX.Element {
  const params = useLocalSearchParams<{id?: string}>();
  const key = routeTitleKey('movie', params.id);
  if (key === null) return <NotFoundPage title={TITLE_COPY.movieNotFoundTitle} body={TITLE_COPY.movieNotFoundBody}/>;
  return <MovieScreen key={key} titleKey={key} initialData={initialData}/>;
}
