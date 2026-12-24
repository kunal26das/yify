import {useLocalSearchParams} from 'expo-router';
import type {JSX} from 'react';
import {useHydrated} from '@/core/ui/layout/useWindowClass';
import {MovieNotFoundPage, TitleTemplatePage} from '../components/PageStates';
import {routeTitleKey} from '../titleModel';
import {MovieScreen} from './TitleScreen';

export function MovieRoute(): JSX.Element {
  const params = useLocalSearchParams<{id?: string}>();
  const hydrated = useHydrated();
  if (!hydrated) return <TitleTemplatePage/>;
  const key = routeTitleKey('movie', params.id);
  if (key === null) return <MovieNotFoundPage/>;
  return <MovieScreen key={key} titleKey={key}/>;
}
