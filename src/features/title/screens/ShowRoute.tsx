import {useLocalSearchParams} from 'expo-router';
import type {JSX} from 'react';
import {ShowNotFoundPage} from '../components/PageStates';
import {routeTitleKey} from '../titleModel';
import {ShowScreen} from './TitleScreen';

export function ShowRoute(): JSX.Element {
  const params = useLocalSearchParams<{id?: string}>();
  const key = routeTitleKey('tv', params.id);
  if (key === null) return <ShowNotFoundPage/>;
  return <ShowScreen key={key} titleKey={key}/>;
}
