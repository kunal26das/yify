import {staticMetadata} from '@/core/config/seo';
import {AboutScreen} from '@/features/settings/screens/AboutScreen';

export function generateMetadata() {
  return staticMetadata('about');
}

export default function AboutRoute() {
  return <AboutScreen/>;
}
