import { useState } from 'react';
import { StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native';

import { colors, fonts, sizes, space, textSize } from '../theme';

type Props = Pick<TextInputProps, 'value' | 'onChangeText' | 'onBlur' | 'onSubmitEditing' | 'keyboardType' | 'inputMode'> & {
  label: string;
  // Under the label: the rule or the expected format, which a placeholder would hide while typing.
  note: string;
  // Written in the field, after the value: "semaines", "€".
  unit: string;
  // Under the field, while there is no error.
  hint?: string;
  error?: string;
};

// A field with its unit inside the box, for the number and money fields.
export function UnitInput({ label, note, unit, hint, error, onBlur, ...input }: Props) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.container}>
      <View>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.note}>{note}</Text>
      </View>
      <View style={[styles.box, focused && styles.focused, error !== undefined && styles.invalid]}>
        <TextInput
          accessibilityLabel={`${label}, en ${unit}. ${note}`}
          onFocus={() => setFocused(true)}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={styles.input}
          {...input}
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
  note: {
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
