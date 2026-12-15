import {ScrollView, StyleSheet, View} from 'react-native';
import {PLUS_NAME} from '@/core/config/app';
import {STATIC_PAGE_NAMES, staticPageTitle} from '@/core/config/seo';
import type {Accent, Preferences, ThemePreference} from '@/core/domain/preferences';
import {Icon} from '@/core/ui/components/Icon';
import {ListItem} from '@/core/ui/components/ListItem';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import type {SegmentOption} from '@/core/ui/components/SegmentedButton';
import {SegmentedButton} from '@/core/ui/components/SegmentedButton';
import {SectionHeader} from '@/core/ui/components/SectionHeader';
import {Text} from '@/core/ui/components/Text';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {Touchable} from '@/core/ui/components/Touchable';
import {ACCENT_NAMES, tokens} from '@/core/ui/theme/tokens';
import {useTheme} from '@/core/ui/theme/useTheme';
import {effectiveAccent, usePlus} from '@/features/monetization/public/plus';
import {setPreference, usePreferences} from '../public/preferences';

export const APPEARANCE_COPY = {
  theme: 'Theme',
  accent: 'Accent',
  trailers: 'Trailers',
  captions: 'Show captions',
  captionsBody: 'Turn on captions when a trailer starts, if available.',
} as const;

export const THEME_OPTIONS: readonly SegmentOption<ThemePreference>[] = [
  {value: 'system', label: 'System', icon: 'brightness_auto'},
  {value: 'light', label: 'Light', icon: 'light_mode'},
  {value: 'dark', label: 'Dark', icon: 'dark_mode'},
];

const SWATCH = 40;
const TARGET = 48;
const LOCK_BADGE = 22;
const SWATCH_COLUMN = 76;

function selectTheme(preferences: Preferences): ThemePreference {
  return preferences.theme;
}

function selectAccent(preferences: Preferences): Accent {
  return preferences.accent;
}

function selectCaptions(preferences: Preferences): boolean {
  return preferences.trailerCaptions;
}

export function accentLabel(id: Accent, locked: boolean): string {
  const name = tokens.accentNames[id];
  return locked ? `${name}, ${PLUS_NAME}` : name;
}

function AccentSwatch({id, selected, locked, onPress}: {id: Accent; selected: boolean; locked: boolean; onPress: () => void}) {
  const theme = useTheme();
  return (
    <View style={[styles.swatchColumn, {width: SWATCH_COLUMN, gap: theme.space.xs}]}>
      <Touchable
        role="radio"
        aria-checked={selected}
        aria-label={accentLabel(id, locked)}
        onPress={onPress}
        shape="full"
        style={[styles.center, {width: TARGET, height: TARGET}]}
      >
        <View style={[styles.center, {width: TARGET, height: TARGET, borderRadius: theme.shape.full, borderWidth: 2, borderColor: selected ? theme.colors.onSurface : 'transparent'}]}>
          <View style={{width: SWATCH, height: SWATCH, borderRadius: theme.shape.full, backgroundColor: tokens.accents[id][theme.scheme].primaryContainer}}/>
        </View>
        {locked ? (
          <View style={[styles.center, styles.lock, {width: LOCK_BADGE, height: LOCK_BADGE, borderRadius: theme.shape.full, backgroundColor: theme.colors.surfaceContainerHighest}]}>
            <Icon name="lock" size={18} color="onSurface"/>
          </View>
        ) : null}
      </Touchable>
      <Text variant="labelMedium" align="center" numberOfLines={1}>{tokens.accentNames[id]}</Text>
    </View>
  );
}

export function AppearanceScreen() {
  const theme = useTheme();
  const title = STATIC_PAGE_NAMES.appearance;
  const preference = usePreferences(selectTheme);
  const stored = usePreferences(selectAccent);
  const captions = usePreferences(selectCaptions);
  const plus = usePlus();
  const current = effectiveAccent<Accent>({stored, status: plus.status, fallback: 'default'});

  const chooseAccent = async (id: Accent) => {
    if (id === 'default' || plus.status === 'plus') {
      setPreference('accent', id);
      return;
    }
    const status = plus.status === 'unknown' ? await plus.ensureKnown() : plus.status;
    if (status === 'plus') setPreference('accent', id);
    else plus.openPaywall('accent_theme');
  };

  return (
    <ScreenScaffold title={title} documentTitle={staticPageTitle('appearance')} width="reading" topBar={<TopAppBar variant="small" title={title} back/>}>
      <ScrollView contentContainerStyle={{paddingVertical: theme.space.lg, gap: theme.space.xl}}>
        <View style={{paddingHorizontal: theme.space.lg, gap: theme.space.md}}>
          <SectionHeader title={APPEARANCE_COPY.theme}/>
          <SegmentedButton
            value={preference}
            options={THEME_OPTIONS}
            accessibilityLabel={APPEARANCE_COPY.theme}
            onChange={(value) => setPreference('theme', value)}
          />
        </View>
        <View style={{paddingHorizontal: theme.space.lg, gap: theme.space.md}}>
          <SectionHeader title={APPEARANCE_COPY.accent}/>
          <View role="radiogroup" aria-label={APPEARANCE_COPY.accent} style={[styles.swatches, {gap: theme.space.sm}]}>
            {ACCENT_NAMES.map((id) => (
              <AccentSwatch
                key={id}
                id={id}
                selected={current === id}
                locked={id !== 'default' && plus.status !== 'plus'}
                onPress={() => void chooseAccent(id)}
              />
            ))}
          </View>
        </View>
        <View>
          <View style={{paddingHorizontal: theme.space.lg, paddingBottom: theme.space.xs}}>
            <SectionHeader title={APPEARANCE_COPY.trailers}/>
          </View>
          <ListItem
            headline={APPEARANCE_COPY.captions}
            supporting={APPEARANCE_COPY.captionsBody}
            trailing={{kind: 'switch', value: captions, onValueChange: (value) => setPreference('trailerCaptions', value)}}
          />
        </View>
      </ScrollView>
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  swatches: {flexDirection: 'row', flexWrap: 'wrap'},
  swatchColumn: {alignItems: 'center'},
  center: {alignItems: 'center', justifyContent: 'center'},
  lock: {position: 'absolute', right: -4, bottom: -4},
});
