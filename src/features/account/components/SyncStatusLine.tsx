import {useEffect, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import type {SyncStatus} from '@/core/domain/sync/types';
import {Button} from '@/core/ui/components/Button';
import {Text} from '@/core/ui/components/Text';
import {useTheme} from '@/core/ui/theme/useTheme';
import {syncNow} from '@/features/sync/public/sync';
import {signInWithFeedback} from '../public/signInFeedback';
import type {SyncAction, SyncLine} from '../syncCopy';
import {SYNC_COPY, syncLine, syncLineTicks} from '../syncCopy';

const TICK_MS = 60_000;

export function useSyncLine(status: SyncStatus): SyncLine | null {
  const active = syncLineTicks(status);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [active]);
  return syncLine(status, now);
}

export function SyncActionButton({action, manual = false}: {action: SyncAction; manual?: boolean}) {
  if (action === 'sign-in') return <Button variant="text" label={SYNC_COPY.signIn} onPress={() => void signInWithFeedback()}/>;
  if (action === 'retry' || manual) return <Button variant="text" label={manual ? SYNC_COPY.syncNow : SYNC_COPY.retry} onPress={syncNow}/>;
  return null;
}

export interface SyncStatusLineProps {
  status: SyncStatus;
  manual?: boolean;
}

export function SyncStatusLine({status, manual = false}: SyncStatusLineProps) {
  const theme = useTheme();
  const line = useSyncLine(status);
  if (line === null) return null;
  const canSync = status.state !== 'deleted' && status.state !== 'syncing';
  return (
    <View style={[styles.row, {gap: theme.space.xs}]}>
      <Text variant="bodySmall" color="onSurfaceVariant" style={styles.text}>{line.text}</Text>
      <SyncActionButton action={line.action} manual={manual && canSync && line.action !== 'sign-in'}/>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap'},
  text: {flexShrink: 1},
});
