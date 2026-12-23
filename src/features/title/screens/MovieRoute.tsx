import {useLocalSearchParams} from 'expo-router';
import type {JSX} from 'react';
import type {MovieTitle} from '@/core/domain/catalog';
import {MovieNotFoundPage} from '../components/PageStates';
import {routeTitleKey} from '../titleModel';
import {MovieScreen} from './TitleScreen';

export function MovieRoute({initialData = null}: {initialData?: MovieTitle | null}): JSX.Element {
  const params = useLocalSearchParams<{id?: string}>();
  const key = routeTitleKey('movie', params.id);
  if (key === null) return <MovieNotFoundPage/>;
  return <MovieScreen key={key} titleKey={key} initialData={initialData}/>;
}
