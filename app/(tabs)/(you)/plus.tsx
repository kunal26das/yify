import {staticMetadata} from '@/core/config/seo';
import {PlusScreen} from '@/features/monetization/screens/PlusScreen';

export function generateMetadata() {
  return staticMetadata('plus');
}

export default function PlusRoute() {
  return <PlusScreen/>;
}
