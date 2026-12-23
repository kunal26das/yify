import {staticMetadata} from '@/core/config/seo';
import {HomeScreen} from '@/features/home/screens/HomeScreen';

export function generateMetadata() {
  return staticMetadata('home');
}

export default function HomeRoute() {
  return <HomeScreen/>;
}
