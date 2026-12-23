import {staticMetadata} from '@/core/config/seo';
import {ListScreen} from '@/features/library/screens/ListScreen';

export function generateMetadata() {
  return staticMetadata('list');
}

export default function ListRoute() {
  return <ListScreen/>;
}
