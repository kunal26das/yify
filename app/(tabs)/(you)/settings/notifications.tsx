import {staticMetadata} from '@/core/config/seo';
import {AlertsSettingsScreen} from '@/features/alerts/screens/AlertsSettingsScreen';

export function generateMetadata() {
  return staticMetadata('notifications');
}

export default function NotificationsSettingsRoute() {
  return <AlertsSettingsScreen/>;
}
