import { Ref, useState } from 'react';
import { StyleSheet, Text, TextInput, TextInputInstance, TextInputProps, View } from 'react-native';

import { colors, fonts, radius, sizes, space } from '../theme';

type Props = TextInputProps & {
  ref?: Ref<TextInputInstance>;
  label: string;
  error?: string;
};

// The app's field: a filled, rounded box under its label; outlined while typing, red with its message on an error.
export function TextField({ label, error, style, onFocus, onBlur, ...input }: Props) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        selectionColor={colors.primary}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={[styles.input, focused && styles.focused, error !== undefined && styles.invalid, style]}
        {...input}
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
    fontSize: 14,
    color: colors.text,
  },
  // The border is always there, transparent, so focusing does not move the text.
  input: {
    minHeight: sizes.control,
    paddingHorizontal: space.l,
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: radius.m,
    backgroundColor: colors.surfaceAlt,
    fontFamily: fonts.regular,
    fontSize: 17,
    color: colors.text,
  },
  focused: {
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  invalid: {
    borderColor: colors.error,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
});
