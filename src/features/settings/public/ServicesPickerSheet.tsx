import type {JSX} from 'react';
import {View} from 'react-native';
import type {RegionCode} from '@/core/domain/providers';
import {Button} from '@/core/ui/components/Button';
import {Sheet} from '@/core/ui/components/Sheet';
import {Text} from '@/core/ui/components/Text';
import {useTheme} from '@/core/ui/theme/useTheme';
import {ServicesGrid} from '../components/ServicesGrid';

export const SERVICES_SHEET_COPY = {
  title: 'Your streaming services',
  subtitle: "Pick the services you pay for. We'll show them first.",
  done: 'Done',
} as const;

export function ServicesPickerSheet({open, onClose, region}: {open: boolean; onClose: () => void; region: RegionCode}): JSX.Element | null {
  const theme = useTheme();
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={SERVICES_SHEET_COPY.title}
      footer={<Button label={SERVICES_SHEET_COPY.done} onPress={onClose}/>}
    >
      <View style={{gap: theme.space.md}}>
        <Text variant="bodyMedium" color="onSurfaceVariant">{SERVICES_SHEET_COPY.subtitle}</Text>
        <ServicesGrid region={region}/>
      </View>
    </Sheet>
  );
}
