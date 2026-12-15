import type {JSX} from 'react';
import {useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {Text} from '@/core/ui/components/Text';
import {Touchable} from '@/core/ui/components/Touchable';
import type {TypeRole} from '@/core/ui/theme/tokens';
import {useTheme} from '@/core/ui/theme/useTheme';

export interface ExpandableTextProps {
  text: string;
  lines: number;
  limit: number;
  variant?: TypeRole;
  color?: 'onSurface' | 'onSurfaceVariant';
}

export const MORE_LABEL = 'More';
export const LESS_LABEL = 'Less';

export function ExpandableText({text, lines, limit, variant = 'bodyLarge', color = 'onSurface'}: ExpandableTextProps): JSX.Element {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const toggles = text.length > limit;
  return (
    <View style={styles.column}>
      <Text variant={variant} color={color} numberOfLines={toggles && !expanded ? lines : undefined}>{text}</Text>
      {toggles ? (
        <Touchable
          onPress={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          shape="full"
          contentColor="primary"
          style={[styles.toggle, {minHeight: theme.layout.minTouchTarget, paddingHorizontal: theme.space.md, marginLeft: -theme.space.md}]}
        >
          <Text variant="labelLarge" color="primary">{expanded ? LESS_LABEL : MORE_LABEL}</Text>
        </Touchable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  column: {alignItems: 'flex-start', alignSelf: 'stretch'},
  toggle: {justifyContent: 'center'},
});
