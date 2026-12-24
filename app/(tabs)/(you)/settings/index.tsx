import {staticMetadata} from '@/core/config/seo';
import {SettingsScreen} from '@/features/settings/screens/SettingsScreen';

export function generateMetadata() {
  return staticMetadata('settings');
}

export default function SettingsRoute() {
  return <SettingsScreen/>;
}
