import {staticMetadata} from '@/core/config/seo';
import {SearchScreen} from '@/features/search/screens/SearchScreen';

export function generateMetadata() {
  return staticMetadata('search');
}

export default function SearchRoute() {
  return <SearchScreen/>;
}
