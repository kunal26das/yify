import {Redirect} from 'expo-router';
import {LEGACY_COPY} from '../legacyCopy';
import {LegacyFrame} from './LegacyFrame';

export function SearchRedirect({href}: {href: string}) {
  return (
    <LegacyFrame title={LEGACY_COPY.searchTitle}>
      <Redirect href={href}/>
    </LegacyFrame>
  );
}
