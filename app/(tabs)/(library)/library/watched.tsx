import {staticMetadata} from '@/core/config/seo';
import {DiaryScreen} from '@/features/library/screens/DiaryScreen';

export function generateMetadata() {
  return staticMetadata('watched');
}

export default function WatchedRoute() {
  return <DiaryScreen/>;
}
