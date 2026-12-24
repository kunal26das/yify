import {staticMetadata} from '@/core/config/seo';
import {AppearanceScreen} from '@/features/settings/screens/AppearanceScreen';

export function generateMetadata() {
  return staticMetadata('appearance');
}

export default function AppearanceRoute() {
  return <AppearanceScreen/>;
}
