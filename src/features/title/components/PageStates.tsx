import type {JSX, ReactNode} from 'react';
import {EmptyState} from '@/core/ui/components/EmptyState';
import {ErrorState} from '@/core/ui/components/ErrorState';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {TITLE_COPY} from '../titleModel';

function StateScaffold({title, children}: {title: string; children: ReactNode}) {
  return (
    <ScreenScaffold title={title} topBar={<TopAppBar variant="small" title={title} back/>}>
      {children}
    </ScreenScaffold>
  );
}

export function NotFoundPage({title}: {title: string}): JSX.Element {
  return (
    <StateScaffold title={title}>
      <EmptyState icon="movie" title={title} body={TITLE_COPY.notFoundBody} primary={{label: TITLE_COPY.goHome, href: '/'}}/>
    </StateScaffold>
  );
}

export function ErrorPage({title, onRetry}: {title: string; onRetry: () => void}): JSX.Element {
  return (
    <StateScaffold title={title}>
      <ErrorState size="page" title={title} onRetry={onRetry}/>
    </StateScaffold>
  );
}

export function OfflinePage(): JSX.Element {
  return (
    <StateScaffold title={TITLE_COPY.offlineTitle}>
      <EmptyState icon="cloud_off" title={TITLE_COPY.offlineTitle} body={TITLE_COPY.offlineBody} primary={{label: TITLE_COPY.openLibrary, href: '/library'}}/>
    </StateScaffold>
  );
}
