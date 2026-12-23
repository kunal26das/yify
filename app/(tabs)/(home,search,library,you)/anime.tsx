import type {ImmutableRequest} from 'expo-router/server';
import {staticMetadata} from '@/core/config/seo';
import {AnimeScreen} from '@/features/anime/screens/AnimeScreen';

export function generateMetadata(request?: ImmutableRequest) {
  return staticMetadata('anime', request?.headers.get('x-forwarded-host') ?? null);
}

export default function AnimeRoute() {
  return <AnimeScreen/>;
}
