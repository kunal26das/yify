import {templateMetadata} from '@/core/config/seo';
import {LegacyShowRedirect} from '@/features/legacy/screens/LegacyShowRedirect';

export function generateMetadata() {
  return templateMetadata('legacy');
}

export default function LegacyShowRoute() {
  return <LegacyShowRedirect/>;
}
