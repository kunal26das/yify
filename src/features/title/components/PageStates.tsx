import type {JSX, ReactNode} from 'react';
import {View} from 'react-native';
import {MOVIE_NOT_FOUND, SHOW_NOT_FOUND, SHOW_UNAVAILABLE} from '@/core/config/seo';
import {EmptyState} from '@/core/ui/components/EmptyState';
import {ErrorState} from '@/core/ui/components/ErrorState';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {VisuallyHidden} from '@/core/ui/components/VisuallyHidden';
import {useTheme} from '@/core/ui/theme/useTheme';
import {TITLE_COPY} from '../titleModel';

interface StateScaffoldProps {
  title: string;
  documentTitle?: string;
  children: ReactNode;
}

function StateScaffold({title, documentTitle, children}: StateScaffoldProps) {
  return (
    <ScreenScaffold title={title} documentTitle={documentTitle} heading="screen" topBar={<TopAppBar variant="small" back/>}>
      {children}
    </ScreenScaffold>
  );
}

export function TitleTemplatePage(): JSX.Element {
  const theme = useTheme();
  return (
    <StateScaffold title={TITLE_COPY.loadingTitle}>
      <View aria-busy style={{gap: theme.space.lg, padding: theme.space.lg}}>
        <VisuallyHidden>{TITLE_COPY.loadingTitle}</VisuallyHidden>
        <Skeleton shape="rect" width="100%" height={220} radius="medium"/>
        <Skeleton shape="text" width="60%" height={28}/>
        <Skeleton shape="text" width="90%" height={16} lines={3}/>
      </View>
    </StateScaffold>
  );
}

export function NotFoundPage({title, body}: {title: string; body: string}): JSX.Element {
  return (
    <StateScaffold title={title}>
      <EmptyState icon="movie" title={title} body={body} headingLevel={1} primary={{label: TITLE_COPY.goHome, href: '/'}}/>
    </StateScaffold>
  );
}

export function MovieNotFoundPage({onRetry}: {onRetry?: () => void}): JSX.Element {
  const home = {label: MOVIE_NOT_FOUND.home, href: '/'};
  return (
    <StateScaffold title={MOVIE_NOT_FOUND.heading} documentTitle={MOVIE_NOT_FOUND.documentTitle}>
      <EmptyState
        icon="movie"
        title={MOVIE_NOT_FOUND.heading}
        body={MOVIE_NOT_FOUND.body}
        headingLevel={1}
        primary={onRetry === undefined ? home : {label: MOVIE_NOT_FOUND.retry, onPress: onRetry}}
        secondary={onRetry === undefined ? undefined : home}
      />
    </StateScaffold>
  );
}

export function ShowNotFoundPage({onRetry}: {onRetry?: () => void}): JSX.Element {
  return (
    <StateScaffold title={SHOW_NOT_FOUND.heading} documentTitle={SHOW_NOT_FOUND.documentTitle}>
      <EmptyState
        icon="tv"
        title={SHOW_NOT_FOUND.heading}
        body={SHOW_NOT_FOUND.body}
        headingLevel={1}
        primary={{label: SHOW_NOT_FOUND.browse, href: '/shows'}}
        secondary={onRetry === undefined ? undefined : {label: SHOW_NOT_FOUND.retry, onPress: onRetry}}
      />
    </StateScaffold>
  );
}

export function ShowUnavailablePage({onRetry}: {onRetry: () => void}): JSX.Element {
  return (
    <StateScaffold title={SHOW_UNAVAILABLE.heading} documentTitle={SHOW_UNAVAILABLE.documentTitle}>
      <ErrorState
        size="page"
        title={SHOW_UNAVAILABLE.heading}
        body={SHOW_UNAVAILABLE.body}
        headingLevel={1}
        onRetry={onRetry}
        retryLabel={SHOW_UNAVAILABLE.retryLabel}
        secondary={{label: SHOW_UNAVAILABLE.browse, href: '/shows'}}
      />
    </StateScaffold>
  );
}

export function ErrorPage({title, onRetry}: {title: string; onRetry: () => void}): JSX.Element {
  return (
    <StateScaffold title={title}>
      <ErrorState size="page" title={title} headingLevel={1} onRetry={onRetry}/>
    </StateScaffold>
  );
}

export function MovieErrorPage({onRetry}: {onRetry: () => void}): JSX.Element {
  return (
    <StateScaffold title={MOVIE_NOT_FOUND.heading} documentTitle={MOVIE_NOT_FOUND.documentTitle}>
      <ErrorState size="page" title={MOVIE_NOT_FOUND.heading} headingLevel={1} onRetry={onRetry}/>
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
