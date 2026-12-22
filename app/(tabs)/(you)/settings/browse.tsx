import type {ImmutableRequest} from 'expo-router/server';
import {staticMetadata} from '@/core/config/seo';
import {BrowseDefaultsScreen} from '@/features/settings/screens/BrowseDefaultsScreen';

export function generateMetadata(request?: ImmutableRequest) {
  return staticMetadata('browse', request?.headers.get('x-forwarded-host') ?? null);
}

export default function BrowseDefaultsRoute() {
  return <BrowseDefaultsScreen/>;
}
