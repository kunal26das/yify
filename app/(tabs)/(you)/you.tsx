import {staticMetadata} from '@/core/config/seo';
import {YouScreen} from '@/features/you/screens/YouScreen';

export function generateMetadata() {
  return staticMetadata('you');
}

export default function YouRoute() {
  return <YouScreen/>;
}
