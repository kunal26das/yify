import {staticMetadata} from '@/core/config/seo';
import {WatchlistScreen} from '@/features/library/screens/WatchlistScreen';

export function generateMetadata() {
  return staticMetadata('watchlist');
}

export default function WatchlistRoute() {
  return <WatchlistScreen/>;
}
