import {staticMetadata} from '@/core/config/seo';
import {BrowseDefaultsScreen} from '@/features/settings/screens/BrowseDefaultsScreen';

export function generateMetadata() {
  return staticMetadata('browse');
}

export default function BrowseDefaultsRoute() {
  return <BrowseDefaultsScreen/>;
}
