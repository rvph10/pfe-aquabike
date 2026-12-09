import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { colors, fonts, sizes, space, textSize } from '../theme';

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min: number;
  max: number;
  // Written in the field, after the number: "semaines", "places".
  unit: string;
  // Under the field, while there is no error: what the number means, such as "soit environ 4 mois".
  hint?: string;
  error?: string;
  onSubmitEditing?: () => void;
};

// A whole number from `min` to `max`. Only digits are kept as they are typed, and the range is written under the
// label, so it is known before an error.
export function NumberField({ label, value, onChange, min, max, unit, hint, error, onSubmitEditing }: Props) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.container}>
      <View>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.range}>
          De {min} à {max}
        </Text>
      </View>
      <View style={[styles.box, focused && styles.focused, error !== undefined && styles.invalid]}>
        <TextInput
          accessibilityLabel={`${label}, en ${unit}, de ${min} à ${max}`}
          value={value}
          onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, String(max).length))}
          keyboardType="number-pad"
          inputMode="numeric"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onSubmitEditing={onSubmitEditing}
          style={styles.input}
        />
        <Text style={styles.unit}>{unit}</Text>
      </View>
      {hint !== undefined && error === undefined && <Text style={styles.hint}>{hint}</Text>}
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
  range: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.muted,
  },
  // The border and the focus contour are on the box, so the unit sits inside the field.
  box: {
    height: sizes.control,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.l,
    gap: space.s,
    borderWidth: sizes.border,
    borderColor: colors.muted,
    backgroundColor: colors.surface,
    outlineStyle: 'solid',
    outlineWidth: 0,
  },
  focused: {
    borderColor: colors.primary,
    outlineWidth: sizes.focus,
    outlineColor: colors.primary,
    outlineOffset: -sizes.focus,
  },
  invalid: {
    borderColor: colors.error,
    outlineColor: colors.error,
  },
  // The input draws no ring of its own: the box shows the focus.
  input: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    fontFamily: fonts.regular,
    fontSize: textSize.body,
    color: colors.text,
    outlineStyle: 'solid',
    outlineWidth: 0,
  },
  unit: {
    fontFamily: fonts.regular,
    fontSize: textSize.body,
    color: colors.muted,
  },
  hint: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.muted,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.error,
  },
});
