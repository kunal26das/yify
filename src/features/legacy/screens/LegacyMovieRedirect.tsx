import {useLocalSearchParams} from 'expo-router';
import {LegacyResolution} from '../components/LegacyResolution';
import {useLegacyMovieTarget} from '../hooks/useLegacyTarget';

export function LegacyMovieRedirect() {
  const params = useLocalSearchParams<{id?: string | string[]}>();
  return <LegacyResolution target={useLegacyMovieTarget(params.id)}/>;
}
