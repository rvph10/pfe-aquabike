import { useId, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, fonts, sizes, space } from '../theme';
import type { DateFieldProps } from './DateField';

// The browser's own date input: calendar on click, typing still possible, read by screen readers.
export function DateField({ label, value, onChange, minimumDate, maximumDate, error, summarized }: DateFieldProps) {
  const [focused, setFocused] = useState(false);
  const errorId = useId();

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <input
        type="date"
        aria-label={label}
        aria-invalid={error !== undefined}
        aria-describedby={error === undefined ? undefined : errorId}
        value={value ?? ''}
        min={minimumDate}
        max={maximumDate}
        onChange={(event) => {
          if (event.target.value !== '') onChange(event.target.value);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{
          boxSizing: 'border-box',
          width: '100%',
          height: sizes.control,
          padding: `0 ${space.l}px`,
          border: `${sizes.border}px solid ${error !== undefined ? colors.error : focused ? colors.primary : colors.muted}`,
          borderRadius: 0,
          // Same focus contour as TextField: over the border, inside the field.
          outline: focused ? `${sizes.focus}px solid ${error !== undefined ? colors.error : colors.primary}` : 'none',
          outlineOffset: -sizes.focus,
          backgroundColor: colors.surface,
          fontFamily: fonts.regular,
          fontSize: 16,
          color: value === null ? colors.muted : colors.text,
        }}
      />
      {error !== undefined && (
        <Text id={errorId} role={summarized ? undefined : 'alert'} style={styles.error}>
          {error}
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
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
});
