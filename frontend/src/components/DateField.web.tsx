import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useId, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts, sizes, space } from '../theme';
import type { Day } from '../utils/dates';
import type { DateFieldProps } from './DateField';
import { isActive } from './isActive';

function toText(day: Day): string {
  return day.split('-').reverse().join('/');
}

// "24/12/2026" -> "2026-12-24"; undefined for an unfinished date or a day that does not exist.
function toDay(text: string): Day | undefined {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (match === null) return undefined;
  const day = `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day) ? day : undefined;
}

// Adds the slashes while typing at the end: "2412" -> "24/12", "5/1/" -> "05/01".
function withSlashes(text: string): string {
  const digits = text
    .replace(/^(\d)\//, '0$1/')
    .replace(/^(\d\d\/)(\d)\//, '$10$2/')
    .replace(/\D/g, '');
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 8)].filter((part) => part !== '').join('/');
}

// Typed day first. The browser's own date input follows the browser's language, month first in English: it only opens
// its calendar here.
export function DateField({ label, value, onChange, minimumDate, maximumDate, error, summarized }: DateFieldProps) {
  const [focused, setFocused] = useState(false);
  // What is being typed, until it is a date.
  const [draft, setDraft] = useState<string>();
  const calendar = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const unreadable = !focused && draft !== undefined && draft !== '' && toDay(draft) === undefined;
  const message = unreadable ? 'Indiquez une date comme 24/12/2026.' : error;

  function type(text: string, atEnd: boolean) {
    const next = atEnd ? withSlashes(text) : text.replace(/[^\d/]/g, '');
    const day = toDay(next);
    setDraft(day !== undefined && next === toText(day) ? undefined : next);
    if (day !== undefined) onChange(day);
  }

  function leave() {
    setFocused(false);
    // With a date already set, an unfinished one goes back to it.
    if (value !== null || draft === '') setDraft(undefined);
  }

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <View>
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder="JJ/MM/AAAA"
          maxLength={10}
          aria-label={label}
          aria-invalid={message !== undefined}
          aria-describedby={message === undefined ? undefined : errorId}
          value={draft ?? (value === null ? '' : toText(value))}
          onChange={(event) => type(event.target.value, event.target.selectionStart === event.target.value.length)}
          onFocus={() => setFocused(true)}
          onBlur={leave}
          style={{
            boxSizing: 'border-box',
            width: '100%',
            height: sizes.control,
            padding: `0 ${sizes.control}px 0 ${space.l}px`,
            border: `${sizes.border}px solid ${message !== undefined ? colors.error : focused ? colors.primary : colors.muted}`,
            borderRadius: 0,
            // Same focus contour as TextField: over the border, inside the field.
            outline: focused ? `${sizes.focus}px solid ${message !== undefined ? colors.error : colors.primary}` : 'none',
            outlineOffset: -sizes.focus,
            backgroundColor: colors.surface,
            fontFamily: fonts.regular,
            fontSize: 16,
            color: colors.text,
          }}
        />
        <input
          ref={calendar}
          type="date"
          tabIndex={-1}
          aria-hidden
          value={value ?? ''}
          min={minimumDate}
          max={maximumDate}
          onChange={(event) => {
            if (event.target.value === '') return;
            setDraft(undefined);
            onChange(event.target.value);
          }}
          style={{ position: 'absolute', right: 0, bottom: 0, width: 1, height: 1, padding: 0, border: 0, opacity: 0, pointerEvents: 'none' }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Ouvrir le calendrier : ${label}`}
          onPress={() => calendar.current?.showPicker()}
          style={(state) => [styles.calendar, isActive(state) && styles.calendarActive]}
        >
          <MaterialIcons name="calendar-today" size={20} color={colors.primary} />
        </Pressable>
      </View>
      {message !== undefined && (
        <Text id={errorId} role={summarized && !unreadable ? undefined : 'alert'} style={styles.error}>
          {message}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: space.s,
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
  },
  calendar: {
    position: 'absolute',
    top: sizes.focus,
    right: sizes.focus,
    bottom: sizes.focus,
    width: sizes.touch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarActive: {
    backgroundColor: colors.surfaceAlt,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
});
