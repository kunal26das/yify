import {staticMetadata} from '@/core/config/seo';
import {StreamingSettingsScreen} from '@/features/settings/screens/StreamingSettingsScreen';

export function generateMetadata() {
  return staticMetadata('streaming');
}

export default function StreamingRoute() {
  return <StreamingSettingsScreen/>;
}
