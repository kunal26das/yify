import {useLocalSearchParams} from 'expo-router';
import type {JSX} from 'react';
import type {MediaType} from '@/core/domain/keys';
import type {TitleDetails} from '@/core/domain/title';
import {NotFoundPage} from '../components/PageStates';
import {routeTitleKey, TITLE_COPY} from '../titleModel';
import {TitleScreen} from './TitleScreen';

export function TitleRoute(props: {type: MediaType; initialData?: TitleDetails | null}): JSX.Element {
  const params = useLocalSearchParams<{id?: string}>();
  const key = routeTitleKey(props.type, params.id);
  if (key === null) return <NotFoundPage title={TITLE_COPY.notFoundTitle}/>;
  return <TitleScreen key={key} titleKey={key} initialData={props.initialData ?? null}/>;
}
