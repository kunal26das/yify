import {staticMetadata} from '@/core/config/seo';
import {ShowsScreen} from '@/features/title/screens/ShowsScreen';

export function generateMetadata() {
  return staticMetadata('shows');
}

export default function ShowsRoute() {
  return <ShowsScreen/>;
}
