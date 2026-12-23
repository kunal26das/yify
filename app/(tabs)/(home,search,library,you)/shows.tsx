import type {ImmutableRequest} from 'expo-router/server';
import {staticMetadata} from '@/core/config/seo';
import {ShowsScreen} from '@/features/title/screens/ShowsScreen';

export function generateMetadata(request?: ImmutableRequest) {
  return staticMetadata('shows', request?.headers.get('x-forwarded-host') ?? null);
}

export default function ShowsRoute() {
  return <ShowsScreen/>;
}
