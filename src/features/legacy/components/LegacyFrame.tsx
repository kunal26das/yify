import type {ReactNode} from 'react';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {TopAppBar} from '@/core/ui/components/TopAppBar';

export function LegacyFrame({title, children}: {title: string; children: ReactNode}) {
  return (
    <ScreenScaffold title={title} width="reading" topBar={<TopAppBar variant="small" title={title} back/>}>
      {children}
    </ScreenScaffold>
  );
}
