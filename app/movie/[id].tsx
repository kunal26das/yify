import {templateMetadata} from '@/core/config/seo';
import {LegacyMovieRedirect} from '@/features/legacy/screens/LegacyMovieRedirect';

export function generateMetadata() {
  return templateMetadata('legacy');
}

export default function LegacyMovieRoute() {
  return <LegacyMovieRedirect/>;
}
