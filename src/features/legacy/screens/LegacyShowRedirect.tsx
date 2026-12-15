import {useLocalSearchParams} from 'expo-router';
import {LegacyResolution} from '../components/LegacyResolution';
import {useLegacyShowTarget} from '../hooks/useLegacyTarget';

export function LegacyShowRedirect() {
  const params = useLocalSearchParams<{imdbId?: string | string[]}>();
  return <LegacyResolution target={useLegacyShowTarget(params.imdbId)}/>;
}
