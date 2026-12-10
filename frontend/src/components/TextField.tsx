import { Ref, useId, useState } from 'react';
import { StyleSheet, Text, TextInput, TextInputInstance, TextInputProps, View } from 'react-native';

import { colors, fonts, sizes, space } from '../theme';

type Props = TextInputProps & {
  ref?: Ref<TextInputInstance>;
  label: string;
  error?: string;
  // The form announces its errors in an ErrorSummary: the field's message is only linked to it.
  summarized?: boolean;
};

export function TextField({ label, error, summarized, style, onFocus, onBlur, ...input }: Props) {
  const [focused, setFocused] = useState(false);
  const errorId = useId();

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={[styles.input, focused && styles.focused, error !== undefined && styles.invalid, style]}
        {...invalid(error, errorId)}
        {...input}
      />
      {error !== undefined && (
        <Text id={errorId} role={summarized ? undefined : 'alert'} style={styles.error}>
          {error}
        </Text>
      )}
    </View>
  );
}

// React Native's types do not know these attributes; react-native-web passes them to the input.
export function invalid(error: string | undefined, errorId: string): object {
  return error === undefined ? {} : { 'aria-invalid': true, 'aria-describedby': errorId };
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
  // No browser focus ring: the focus contour below replaces it.
  input: {
    height: sizes.control,
    paddingHorizontal: space.l,
    borderWidth: sizes.border,
    borderColor: colors.muted,
    backgroundColor: colors.surface,
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.text,
    outlineStyle: 'solid',
    outlineWidth: 0,
  },
  // Drawn over the border, inside the field, so focusing does not move the text.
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
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
});
