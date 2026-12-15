import type {Query, QueryClient, QueryMeta} from '@tanstack/react-query';

export interface QuerySnapshot<T> {
  data: T;
  savedAt: number;
}

export type SnapshotReader<T> = () => QuerySnapshot<T> | null;

const SNAPSHOT_META = 'v2.snapshot';

export function snapshotMeta<T>(read: SnapshotReader<T>): QueryMeta {
  return {[SNAPSHOT_META]: read};
}

function deferredSnapshot(query: Query): QuerySnapshot<unknown> | null {
  const read = query.meta?.[SNAPSHOT_META];
  return typeof read === 'function' ? (read as SnapshotReader<unknown>)() : null;
}

export function seedSnapshots(client: QueryClient): () => void {
  return client.getQueryCache().subscribe((event) => {
    if (event.type !== 'observerAdded' || event.query.state.data !== undefined) return;
    const snapshot = deferredSnapshot(event.query);
    if (snapshot === null) return;
    event.query.setState({data: snapshot.data, dataUpdatedAt: snapshot.savedAt, error: null, isInvalidated: false, status: 'success'});
  });
}
