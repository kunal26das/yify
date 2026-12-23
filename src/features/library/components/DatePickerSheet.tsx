import {useRef, useState} from 'react';
import type {HostInstance, ViewProps} from 'react-native';
import {StyleSheet, View} from 'react-native';
import {localToday} from '@/core/domain/dates';
import {Button} from '@/core/ui/components/Button';
import {IconButton} from '@/core/ui/components/IconButton';
import {Sheet} from '@/core/ui/components/Sheet';
import {Text} from '@/core/ui/components/Text';
import {Touchable} from '@/core/ui/components/Touchable';
import {IS_WEB} from '@/core/ui/environment';
import {useTheme} from '@/core/ui/theme/useTheme';
import type {CalendarMonth} from '../calendar';
import {clampIso, compareMonths, dateKeyStep, dayName, monthOf, monthTitle, monthWeeks, shiftMonth, weekdayInitials, weekdayNames} from '../calendar';
import {clock} from '../stores/clock';

export interface DatePickerSheetProps {
  open: boolean;
  value: string;
  onChange: (isoDate: string) => void;
  onClose: () => void;
  max: string;
  min: string;
}

interface KeyboardLike {
  key?: string;
  preventDefault?: () => void;
}

export const DATE_PICKER_TITLE = 'Date watched';
export const PREVIOUS_MONTH = 'Previous month';
export const NEXT_MONTH = 'Next month';
const CELL = 48;

function selectedProps(selected: boolean): Pick<ViewProps, 'aria-selected'> | {'aria-pressed': boolean} {
  return IS_WEB ? {'aria-pressed': selected} : {'aria-selected': selected};
}

export function DatePickerSheet({open, value, onChange, onClose, max, min}: DatePickerSheetProps) {
  const theme = useTheme();
  const [selected, setSelected] = useState(() => clampIso(value, min, max));
  const [visible, setVisible] = useState<CalendarMonth>(() => monthOf(clampIso(value, min, max)));
  const [openedWith, setOpenedWith] = useState<{open: boolean; value: string}>({open, value});
  const days = useRef(new Map<string, HostInstance | null>());
  const today = localToday(clock.now());

  if (openedWith.open !== open || openedWith.value !== value) {
    setOpenedWith({open, value});
    if (open) {
      const start = clampIso(value, min, max);
      setSelected(start);
      setVisible(monthOf(start));
    }
  }

  const canGoBack = compareMonths(visible, monthOf(min)) > 0;
  const canGoForward = compareMonths(visible, monthOf(max)) < 0;
  const initials = weekdayInitials();
  const names = weekdayNames();

  const select = (iso: string, focus: boolean) => {
    const next = clampIso(iso, min, max);
    setSelected(next);
    setVisible(monthOf(next));
    if (focus) setTimeout(() => days.current.get(next)?.focus(), 0);
  };
  const onKeyDown = (event: unknown) => {
    const keyboard = event as KeyboardLike;
    const next = dateKeyStep(keyboard.key ?? '', selected);
    if (next === null) return;
    keyboard.preventDefault?.();
    select(next, true);
  };
  const keyboard = (IS_WEB ? {onKeyDown} : {}) as Pick<ViewProps, 'onKeyDown'>;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={DATE_PICKER_TITLE}
      footer={(
        <>
          <Button label="Cancel" variant="text" onPress={onClose}/>
          <Button label="Done" onPress={() => {
            onChange(selected);
            onClose();
          }}/>
        </>
      )}
    >
      <View style={[styles.header, {gap: theme.space.xs}]}>
        <IconButton icon="chevron_left" label={PREVIOUS_MONTH} disabled={!canGoBack} onPress={() => setVisible(shiftMonth(visible, -1))}/>
        <Text variant="titleMedium" align="center" aria-live="polite" style={styles.grow}>{monthTitle(visible)}</Text>
        <IconButton icon="chevron_right" label={NEXT_MONTH} disabled={!canGoForward} onPress={() => setVisible(shiftMonth(visible, 1))}/>
      </View>
      <View {...keyboard} style={[styles.grid, {marginHorizontal: -theme.space.md}]}>
        <View aria-hidden style={styles.week}>
          {initials.map((initial, index) => (
            <View key={names[index]} style={[styles.cell, {width: CELL, height: CELL / 1.5}]}>
              <Text variant="labelMedium" color="onSurfaceVariant">{initial}</Text>
            </View>
          ))}
        </View>
        {monthWeeks(visible).map((week, row) => (
          <View key={week.find((day) => day !== null) ?? String(row)} style={styles.week}>
            {week.map((day, column) => {
              if (day === null) return <View key={`blank-${row}-${column}`} style={{width: CELL, height: CELL}}/>;
              const isSelected = day === selected;
              const disabled = day > max || day < min;
              const isToday = day === today;
              return (
                <Touchable
                  key={day}
                  ref={(node: HostInstance | null) => {
                    days.current.set(day, node);
                  }}
                  role="button"
                  aria-label={dayName(day)}
                  {...selectedProps(isSelected)}
                  aria-disabled={disabled}
                  disabled={disabled}
                  tabIndex={IS_WEB ? (isSelected ? 0 : -1) : undefined}
                  onPress={() => select(day, false)}
                  shape="full"
                  contentColor={isSelected ? 'onPrimary' : 'onSurface'}
                  style={[
                    styles.cell,
                    {
                      width: CELL,
                      height: CELL,
                      borderRadius: theme.shape.full,
                      backgroundColor: isSelected ? theme.colors.primary : undefined,
                      borderWidth: isToday && !isSelected ? 1 : 0,
                      borderColor: theme.colors.primary,
                      opacity: disabled ? 0.38 : 1,
                    },
                  ]}
                >
                  <Text variant="bodyLarge" color={isSelected ? 'onPrimary' : 'onSurface'} aria-hidden>{String(Number(day.slice(8, 10)))}</Text>
                </Touchable>
              );
            })}
          </View>
        ))}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  header: {flexDirection: 'row', alignItems: 'center'},
  grow: {flex: 1},
  grid: {alignSelf: 'center'},
  week: {flexDirection: 'row', justifyContent: 'center'},
  cell: {alignItems: 'center', justifyContent: 'center'},
});
