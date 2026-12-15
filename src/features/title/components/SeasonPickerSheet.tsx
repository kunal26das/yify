import type {JSX} from 'react';
import type {SeasonSummary} from '@/core/domain/title';
import {ListItem} from '@/core/ui/components/ListItem';
import {Sheet} from '@/core/ui/components/Sheet';
import {seasonCards, SEASON_COPY} from '../titleModel';

export interface SeasonPickerSheetProps {
  open: boolean;
  onClose: () => void;
  seasons: readonly SeasonSummary[];
  current: number;
  onSelect: (seasonNumber: number) => void;
}

export function SeasonPickerSheet({open, onClose, seasons, current, onSelect}: SeasonPickerSheetProps): JSX.Element {
  return (
    <Sheet open={open} onClose={onClose} title={SEASON_COPY.picker}>
      {seasonCards(seasons).map((card) => (
        <ListItem
          key={card.seasonNumber}
          headline={card.label}
          supporting={card.meta === '' ? undefined : card.meta}
          trailing={{kind: 'check', checked: card.seasonNumber === current}}
          onPress={() => onSelect(card.seasonNumber)}
        />
      ))}
    </Sheet>
  );
}
