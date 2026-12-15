import {legacyShowsToSearch} from '@/core/domain/legacyUrls';
import {searchHref} from '@/core/navigation/hrefs';
import {SearchRedirect} from '../components/SearchRedirect';

export function LegacyShowsRedirect() {
  return <SearchRedirect href={searchHref(legacyShowsToSearch())}/>;
}
