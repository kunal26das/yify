import {useLocalSearchParams} from 'expo-router';
import type {JSX} from 'react';
import {useHydrated} from '@/core/ui/layout/useWindowClass';
import {ShowNotFoundPage, TitleTemplatePage} from '../components/PageStates';
import {routeTitleKey} from '../titleModel';
import {ShowScreen} from './TitleScreen';

export function ShowRoute(): JSX.Element {
  const params = useLocalSearchParams<{id?: string}>();
  const hydrated = useHydrated();
  if (!hydrated) return <TitleTemplatePage/>;
  const key = routeTitleKey('tv', params.id);
  if (key === null) return <ShowNotFoundPage/>;
  return <ShowScreen key={key} titleKey={key}/>;
}
