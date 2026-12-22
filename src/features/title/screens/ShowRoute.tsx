import {useLocalSearchParams} from 'expo-router';
import type {JSX} from 'react';
import {NotFoundPage} from '../components/PageStates';
import {routeTitleKey, TITLE_COPY} from '../titleModel';
import {ShowScreen} from './TitleScreen';

export function ShowRoute(): JSX.Element {
  const params = useLocalSearchParams<{id?: string}>();
  const key = routeTitleKey('tv', params.id);
  if (key === null) return <NotFoundPage title={TITLE_COPY.showNotFoundTitle} body={TITLE_COPY.showNotFoundBody}/>;
  return <ShowScreen key={key} titleKey={key}/>;
}
