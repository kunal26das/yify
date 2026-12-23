import {staticMetadata} from '@/core/config/seo';
import {ListsScreen} from '@/features/library/screens/ListsScreen';

export function generateMetadata() {
  return staticMetadata('lists');
}

export default function ListsRoute() {
  return <ListsScreen/>;
}
