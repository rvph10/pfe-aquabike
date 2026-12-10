import { useId, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { colors, fonts, sizes, space, textSize } from '../theme';
import { COUNTRIES, join, split, typed } from '../utils/phone';
import { invalid } from './TextField';

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
  error?: string;
  // See TextField.
  summarized?: boolean;
  onSubmitEditing?: () => void;
};

// The website's phone field: the country code in the browser's own list, Belgium first, then the number. It gives
// the same "+32 470123456" as the app's field.
export function PhoneField({ label, value, onChange, autoFocus, error, summarized, onSubmitEditing }: Props) {
  const errorId = useId();
  const initial = split(value);
  const [country, setCountry] = useState(initial.country);
  const [national, setNational] = useState(initial.national);
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.box, focused && styles.focused, error !== undefined && styles.invalid]}>
        <select
          aria-label={`${label} : pays`}
          value={country.code}
          onChange={(event) => {
            const chosen = COUNTRIES.find((item) => item.code === event.target.value) ?? COUNTRIES[0];
            setCountry(chosen);
            onChange(join(chosen, national));
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={{
            height: '100%',
            padding: `0 ${space.s}px 0 ${space.l}px`,
            border: 'none',
            borderRight: `${sizes.border}px solid ${colors.border}`,
            borderRadius: 0,
            outline: 'none',
            backgroundColor: colors.surface,
            fontFamily: fonts.regular,
            fontSize: textSize.body,
            color: colors.text,
          }}
        >
          {COUNTRIES.map((item) => (
            <option key={item.code} value={item.code}>
              {`${item.code} ${item.dial}`}
            </option>
          ))}
        </select>
        <TextInput
          accessibilityLabel={label}
          value={national}
          onChangeText={(text) => {
            const read = typed(country, text);
            const digits = read.national.replace(/[^\d\s]/g, '');
            setCountry(read.country);
            setNational(digits);
            onChange(join(read.country, digits));
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onSubmitEditing={onSubmitEditing}
          autoFocus={autoFocus}
          keyboardType="phone-pad"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder={country.code === 'BE' ? '470 12 34 56' : 'Numéro'}
          placeholderTextColor={colors.muted}
          style={styles.input}
          {...invalid(error, errorId)}
        />
      </View>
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
    fontSize: textSize.small,
    color: colors.primary,
  },
  // The border and the focus contour are on the box, around both the country and the number.
  box: {
    height: sizes.control,
    flexDirection: 'row',
    alignItems: 'center',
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
  input: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    paddingHorizontal: space.l,
    fontFamily: fonts.regular,
    fontSize: textSize.body,
    color: colors.text,
    outlineStyle: 'solid',
    outlineWidth: 0,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.error,
  },
});
