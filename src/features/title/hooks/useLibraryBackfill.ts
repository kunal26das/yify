import {useEffect} from 'react';
import type {TitleKey} from '@/core/domain/keys';
import type {TitleSummary} from '@/core/domain/title';
import {backfillSnapshot} from '@/features/library/public/backfill';
import {snapshotOf} from '../titleModel';

export function useLibraryBackfill(key: TitleKey, header: TitleSummary | null): void {
  useEffect(() => {
    if (header !== null) backfillSnapshot(key, snapshotOf(header));
  }, [key, header]);
}
