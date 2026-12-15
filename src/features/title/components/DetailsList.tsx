import type {JSX} from 'react';
import {StyleSheet, View} from 'react-native';
import {railGutter} from '@/core/ui/components/Rail';
import {SectionHeader} from '@/core/ui/components/SectionHeader';
import {Text} from '@/core/ui/components/Text';
import type {WindowClass} from '@/core/ui/layout/windowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import type {DetailRow} from '../titleModel';
import {TITLE_COPY} from '../titleModel';

export function DetailsList({rows, windowClass}: {rows: readonly DetailRow[]; windowClass: WindowClass}): JSX.Element | null {
  const theme = useTheme();
  if (rows.length === 0) return null;
  return (
    <View style={[styles.section, {gap: theme.space.md}, railGutter(theme.layout.gutter[windowClass])]}>
      <SectionHeader title={TITLE_COPY.details}/>
      {rows.map((row) => (
        <View key={row.label} style={{gap: theme.space.xxs}}>
          <Text variant="bodyMedium" color="onSurfaceVariant">{row.label}</Text>
          <Text variant="bodyLarge">{row.value}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({section: {alignSelf: 'stretch'}});
