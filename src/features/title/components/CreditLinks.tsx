import type {JSX} from 'react';
import {Fragment} from 'react';
import {StyleSheet, View} from 'react-native';
import {personHref} from '@/core/navigation/hrefs';
import {railGutter} from '@/core/ui/components/Rail';
import {Text} from '@/core/ui/components/Text';
import {Touchable} from '@/core/ui/components/Touchable';
import type {WindowClass} from '@/core/ui/layout/windowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import type {PersonLink} from '../titleModel';

export interface CreditLinksProps {
  label: string;
  people: readonly PersonLink[];
  windowClass: WindowClass;
  onOpenPerson: (person: PersonLink) => void;
}

export function CreditLinks({label, people, windowClass, onOpenPerson}: CreditLinksProps): JSX.Element | null {
  const theme = useTheme();
  if (people.length === 0) return null;
  return (
    <View style={[styles.line, railGutter(theme.layout.gutter[windowClass])]}>
      <Text variant="bodyMedium" color="onSurfaceVariant">{`${label}: `}</Text>
      {people.map((person, index) => (
        <Fragment key={person.key}>
          <Touchable
            href={personHref(person.key, person.slug)}
            onPress={() => onOpenPerson(person)}
            accessibilityRole="link"
            shape="extraSmall"
            style={[styles.link, {minHeight: theme.layout.minTouchTarget}]}
          >
            <Text variant="bodyMedium" style={styles.underline}>{person.name}</Text>
          </Touchable>
          {index < people.length - 1 ? <Text variant="bodyMedium" color="onSurfaceVariant">{', '}</Text> : null}
        </Fragment>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  line: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'},
  link: {justifyContent: 'center'},
  underline: {textDecorationLine: 'underline'},
});
