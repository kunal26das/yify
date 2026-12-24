import {staticMetadata} from '@/core/config/seo';
import {AccountSettingsScreen} from '@/features/account/screens/AccountSettingsScreen';

export function generateMetadata() {
  return staticMetadata('account');
}

export default function AccountRoute() {
  return <AccountSettingsScreen/>;
}
