import type {ImmutableRequest} from 'expo-router/server';
import {ShowRoute} from '@/features/title/screens/ShowRoute';

type Params = Record<string, string | string[]>;

export async function generateMetadata(request: ImmutableRequest | undefined, params: Params) {
  const {showMetadata} = await import('@/server/seo/titlePage');
  return showMetadata(request, params);
}

export default function TvRoute() {
  return <ShowRoute/>;
}
