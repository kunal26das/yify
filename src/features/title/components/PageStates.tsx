import type {JSX, ReactNode} from 'react';
import {EmptyState} from '@/core/ui/components/EmptyState';
import {ErrorState} from '@/core/ui/components/ErrorState';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {TITLE_COPY} from '../titleModel';

function StateScaffold({title, barTitle, children}: {title: string; barTitle?: string; children: ReactNode}) {
  return (
    <ScreenScaffold title={title} heading="screen" topBar={<TopAppBar variant="small" title={barTitle} back/>}>
      {children}
    </ScreenScaffold>
  );
}

export function NotFoundPage({title, body}: {title: string; body: string}): JSX.Element {
  return (
    <StateScaffold title={title}>
      <EmptyState icon="movie" title={title} body={body} headingLevel={1} primary={{label: TITLE_COPY.goHome, href: '/'}}/>
    </StateScaffold>
  );
}

export function ErrorPage({title, onRetry}: {title: string; onRetry: () => void}): JSX.Element {
  return (
    <StateScaffold title={title} barTitle={title}>
      <ErrorState size="page" title={title} onRetry={onRetry}/>
    </StateScaffold>
  );
}

export function OfflinePage(): JSX.Element {
  return (
    <StateScaffold title={TITLE_COPY.offlineTitle}>
      <EmptyState icon="cloud_off" title={TITLE_COPY.offlineTitle} body={TITLE_COPY.offlineBody} headingLevel={1} primary={{label: TITLE_COPY.openLibrary, href: '/library'}}/>
    </StateScaffold>
  );
}
