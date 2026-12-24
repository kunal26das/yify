import type {AccessibilityActionEvent, GestureResponderEvent, ViewProps} from 'react-native';
import {Pressable, StyleSheet, View} from 'react-native';
import type {HalfStars} from '@/core/domain/library';
import type {IconName} from '@/core/ui/icons/glyphs';
import {Button} from '@/core/ui/components/Button';
import {Icon} from '@/core/ui/components/Icon';
import {Text} from '@/core/ui/components/Text';
import {IS_WEB} from '@/core/ui/environment';
import {useTheme} from '@/core/ui/theme/useTheme';
import {ratingAnnouncement} from '../diaryView';

export interface StarRatingProps {
  value: HalfStars | null;
  onChange: (value: HalfStars | null) => void;
  label: string;
}

interface KeyboardLike {
  key?: string;
  preventDefault?: () => void;
}

export const STAR_COUNT = 5;
export const CLEAR_RATING = 'Clear rating';
const MAX_HALF_STARS = 10;
const TARGET = 48;

export function toHalfStars(value: number): HalfStars | null {
  if (value <= 0) return null;
  return Math.min(MAX_HALF_STARS, Math.round(value)) as HalfStars;
}

export function starGlyph(star: number, value: HalfStars | null): {icon: IconName; filled: boolean} {
  const current = value ?? 0;
  if (current >= star * 2) return {icon: 'star', filled: true};
  if (current === star * 2 - 1) return {icon: 'star_half', filled: false};
  return {icon: 'star', filled: false};
}

export function ratingForKey(key: string, value: HalfStars | null): HalfStars | null | undefined {
  const current = value ?? 0;
  if (key === 'ArrowRight' || key === 'ArrowUp') return toHalfStars(Math.min(MAX_HALF_STARS, current + 1));
  if (key === 'ArrowLeft' || key === 'ArrowDown') return toHalfStars(current - 1);
  if (key === 'End') return MAX_HALF_STARS;
  if (key === 'Home') return 1;
  if (key === 'Delete' || key === 'Backspace') return null;
  return undefined;
}

export function ratingForPress(star: number, locationX: number | undefined, width: number): HalfStars {
  const left = locationX !== undefined && Number.isFinite(locationX) && locationX < width / 2;
  return (left ? star * 2 - 1 : star * 2) as HalfStars;
}

export function StarRating({value, onChange, label}: StarRatingProps) {
  const theme = useTheme();
  const announcement = ratingAnnouncement(value);
  const step = (key: string) => {
    const next = ratingForKey(key, value);
    if (next === undefined || next === value) return false;
    onChange(next);
    return true;
  };
  const onAccessibilityAction = (event: AccessibilityActionEvent) => {
    if (event.nativeEvent.actionName === 'increment') step('ArrowRight');
    if (event.nativeEvent.actionName === 'decrement') step('ArrowLeft');
  };
  const onKeyDown = (event: unknown) => {
    const keyboard = event as KeyboardLike;
    if (ratingForKey(keyboard.key ?? '', value) === undefined) return;
    keyboard.preventDefault?.();
    step(keyboard.key ?? '');
  };
  const keyboard = (IS_WEB ? {onKeyDown, tabIndex: 0} : {}) as Pick<ViewProps, 'onKeyDown' | 'tabIndex'>;

  return (
    <View style={[styles.column, {gap: theme.space.xs}]}>
      <Text variant="labelLarge" color="onSurfaceVariant">{label}</Text>
      <View
        accessible
        role="slider"
        accessibilityRole="adjustable"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={STAR_COUNT}
        aria-valuenow={(value ?? 0) / 2}
        aria-valuetext={announcement}
        accessibilityActions={[{name: 'increment'}, {name: 'decrement'}]}
        onAccessibilityAction={onAccessibilityAction}
        {...keyboard}
        style={[styles.stars, {borderRadius: theme.shape.small}]}
      >
        {Array.from({length: STAR_COUNT}, (_, index) => {
          const star = index + 1;
          const glyph = starGlyph(star, value);
          const empty = glyph.icon === 'star' && !glyph.filled;
          return (
            <Pressable
              key={star}
              aria-hidden
              focusable={false}
              importantForAccessibility="no-hide-descendants"
              onPress={(event: GestureResponderEvent) => onChange(ratingForPress(star, event.nativeEvent.locationX, TARGET))}
              style={[styles.star, {width: TARGET, height: TARGET}]}
            >
              <Icon name={glyph.icon} size={TARGET} filled={glyph.filled} color={empty ? 'outline' : 'ratingStar'}/>
            </Pressable>
          );
        })}
      </View>
      <View style={[styles.footer, {gap: theme.space.sm}]}>
        <Text variant="bodyMedium" color="onSurfaceVariant" aria-live="polite">{announcement}</Text>
        {value === null ? null : <Button label={CLEAR_RATING} variant="text" onPress={() => onChange(null)}/>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  column: {alignSelf: 'stretch'},
  stars: {flexDirection: 'row', alignSelf: 'flex-start'},
  star: {alignItems: 'center', justifyContent: 'center'},
  footer: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48},
});
