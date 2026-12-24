import {templateMetadata} from '@/core/config/seo';
import {MovieRoute as MovieScreenRoute} from '@/features/title/screens/MovieRoute';

export function generateMetadata() {
  return templateMetadata('movie');
}

export default function MovieRoute() {
  return <MovieScreenRoute/>;
}
