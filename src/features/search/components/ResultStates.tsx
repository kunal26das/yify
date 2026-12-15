import type {ReactNode} from 'react';
import {StyleSheet, View} from 'react-native';
import {EmptyState} from '@/core/ui/components/EmptyState';
import {ErrorState} from '@/core/ui/components/ErrorState';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {VisuallyHidden} from '@/core/ui/components/VisuallyHidden';
import {useTheme} from '@/core/ui/theme/useTheme';
import {SEARCH_COPY} from '../copy';
import {useGutterStyle} from '../platform/gutter';
import type {ResultsStatus} from '../results';

const ROW_POSTER = {width: 56, height: 84};

export function RowSkeletons({count, label = true}: {count: number; label?: boolean}) {
  const theme = useTheme();
  const gutter = useGutterStyle();
  return (
    <View aria-busy style={[gutter, {gap: theme.space.md, paddingVertical: theme.space.sm}]}>
      {label ? <VisuallyHidden>{SEARCH_COPY.loading}</VisuallyHidden> : null}
      {Array.from({length: count}, (_, index) => (
        <View key={index} style={[styles.row, {gap: theme.space.lg}]}>
          <Skeleton shape="rect" width={ROW_POSTER.width} height={ROW_POSTER.height} radius="small"/>
          <View style={styles.grow}>
            <Skeleton shape="text" width="70%" lines={2}/>
          </View>
        </View>
      ))}
    </View>
  );
}

export function OfflineState() {
  return <EmptyState icon="cloud_off" title={SEARCH_COPY.offlineTitle} body={SEARCH_COPY.offlineBody} primary={{label: SEARCH_COPY.openLibrary, href: '/library'}}/>;
}

export function LoadErrorState({onRetry}: {onRetry: () => void}) {
  return <ErrorState title={SEARCH_COPY.loadError} onRetry={onRetry}/>;
}

export function StatusFallback({status, onRetry, empty}: {status: ResultsStatus; onRetry: () => void; empty: ReactNode}) {
  if (status === 'error') return <LoadErrorState onRetry={onRetry}/>;
  if (status === 'offline') return <OfflineState/>;
  if (status === 'ready') return <>{empty}</>;
  return null;
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center'},
  grow: {flex: 1, minWidth: 0},
});
