import {staticMetadata} from '@/core/config/seo';
import {RecentScreen} from '@/features/library/screens/RecentScreen';

export function generateMetadata() {
  return staticMetadata('recent');
}

export default function RecentRoute() {
  return <RecentScreen/>;
}
