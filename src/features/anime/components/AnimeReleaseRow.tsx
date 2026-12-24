import {memo} from 'react';
import {StyleSheet, View} from 'react-native';
import type {AnimeRelease} from '@/core/domain/catalog';
import {Text} from '@/core/ui/components/Text';
import {useTheme} from '@/core/ui/theme/useTheme';
import {categoryLabel, releaseStats, uploadedLabel} from '../animeModel';

export const AnimeReleaseRow = memo(function AnimeReleaseRow({release}: {release: AnimeRelease}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.row,
        {
          gap: theme.space.xs,
          paddingVertical: theme.space.md,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.colors.outlineVariant,
        },
      ]}
    >
      <View style={[styles.heading, {gap: theme.space.sm}]}>
        <Text variant="labelMedium" color="primary">{categoryLabel(release.category)}</Text>
        <Text variant="labelMedium" color="onSurfaceVariant">{release.size}</Text>
      </View>
      <Text variant="bodyLarge" selectable>{release.title}</Text>
      <Text variant="bodySmall" color="onSurfaceVariant">{uploadedLabel(release.uploadedAt)}</Text>
      <Text variant="bodySmall" color="onSurfaceVariant">{releaseStats(release)}</Text>
    </View>
  );
});

const styles = StyleSheet.create({
  row: {alignSelf: 'stretch'},
  heading: {flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between'},
});
