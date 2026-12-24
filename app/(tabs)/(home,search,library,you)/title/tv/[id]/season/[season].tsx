import {templateMetadata} from '@/core/config/seo';
import {SeasonRoute} from '@/features/title/screens/SeasonRoute';

export function generateMetadata() {
  return templateMetadata('season');
}

export default function SeasonPage() {
  return <SeasonRoute/>;
}
