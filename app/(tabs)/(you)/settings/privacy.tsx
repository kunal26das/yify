import {staticMetadata} from '@/core/config/seo';
import {PrivacySettingsScreen} from '@/features/settings/screens/PrivacySettingsScreen';

export function generateMetadata() {
  return staticMetadata('privacy');
}

export default function PrivacyRoute() {
  return <PrivacySettingsScreen/>;
}
