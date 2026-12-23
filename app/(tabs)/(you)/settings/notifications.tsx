import type {ImmutableRequest} from 'expo-router/server';
import {staticMetadata} from '@/core/config/seo';
import {AlertsSettingsScreen} from '@/features/alerts/screens/AlertsSettingsScreen';

export function generateMetadata(request?: ImmutableRequest) {
  return staticMetadata('notifications', request?.headers.get('x-forwarded-host') ?? null);
}

export default function NotificationsSettingsRoute() {
  return <AlertsSettingsScreen/>;
}
