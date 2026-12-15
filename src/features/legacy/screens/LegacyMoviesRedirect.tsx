import {useLocalSearchParams} from 'expo-router';
import {legacyMoviesToSearch} from '@/core/domain/legacyUrls';
import {searchHref} from '@/core/navigation/hrefs';
import {SearchRedirect} from '../components/SearchRedirect';

export function LegacyMoviesRedirect() {
  const params = useLocalSearchParams<Record<string, string | string[]>>();
  return <SearchRedirect href={searchHref(legacyMoviesToSearch(params))}/>;
}
