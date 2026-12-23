import {templateMetadata} from '@/core/config/seo';
import {LegacyMoviesRedirect} from '@/features/legacy/screens/LegacyMoviesRedirect';

export function generateMetadata() {
  return templateMetadata('legacy');
}

export default function LegacyMoviesRoute() {
  return <LegacyMoviesRedirect/>;
}
