import {templateMetadata} from '@/core/config/seo';
import {ShowRoute} from '@/features/title/screens/ShowRoute';

export function generateMetadata() {
  return templateMetadata('tv');
}

export default function TvRoute() {
  return <ShowRoute/>;
}
