import {staticMetadata} from '@/core/config/seo';
import {AnimeScreen} from '@/features/anime/screens/AnimeScreen';

export function generateMetadata() {
  return staticMetadata('anime');
}

export default function AnimeRoute() {
  return <AnimeScreen/>;
}
