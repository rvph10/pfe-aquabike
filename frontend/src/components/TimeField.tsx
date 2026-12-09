import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, fonts, sizes, space, textSize } from '../theme';

type Props = {
  label: string;
  // "18:30", or '' while empty.
  value: string;
  onChange: (value: string) => void;
  error?: string;
  onSubmitEditing?: () => void;
};

// The browser's own time input, in steps of 15 minutes: no format to guess. Staff screens only, which run on the
// website: there is no phone version.
export function TimeField({ label, value, onChange, error, onSubmitEditing }: Props) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <input
        type="time"
        step={900}
        aria-label={label}
        aria-invalid={error !== undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') onSubmitEditing?.();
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
          fontSize: textSize.body,
          color: colors.text,
        }}
      />
      {error !== undefined && (
        <Text role="alert" style={styles.error}>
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
    fontSize: textSize.small,
    color: colors.primary,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.error,
  },
});
