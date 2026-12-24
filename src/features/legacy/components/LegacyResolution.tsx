import {Redirect} from 'expo-router';
import {EmptyState} from '@/core/ui/components/EmptyState';
import {LEGACY_COPY} from '../legacyCopy';
import type {LegacyTarget} from '../legacyTarget';
import {LegacyFrame} from './LegacyFrame';
import {ResolvingTitle} from './ResolvingTitle';

export function OldLinkState() {
  return (
    <LegacyFrame title={LEGACY_COPY.barTitle}>
      <EmptyState
        icon="history"
        title={LEGACY_COPY.oldLinkTitle}
        body={LEGACY_COPY.oldLinkBody}
        primary={{label: LEGACY_COPY.search, href: '/search'}}
        secondary={{label: LEGACY_COPY.home, href: '/'}}
      />
    </LegacyFrame>
  );
}

export function LegacyResolution({target}: {target: LegacyTarget}) {
  if (target.state === 'old-link') return <OldLinkState/>;
  return (
    <LegacyFrame title={LEGACY_COPY.resolvingTitle}>
      <ResolvingTitle/>
      <Redirect href={target.href}/>
    </LegacyFrame>
  );
}
