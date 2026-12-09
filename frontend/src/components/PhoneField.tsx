import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts, radius, space, textSize } from '../theme';

// The centre's clients live in Belgium or just across a border: the list stays short.
const COUNTRIES = [
  { code: 'BE', name: 'Belgique', dial: '+32' },
  { code: 'FR', name: 'France', dial: '+33' },
  { code: 'NL', name: 'Pays-Bas', dial: '+31' },
  { code: 'LU', name: 'Luxembourg', dial: '+352' },
  { code: 'DE', name: 'Allemagne', dial: '+49' },
  { code: 'GB', name: 'Royaume-Uni', dial: '+44' },
  { code: 'CH', name: 'Suisse', dial: '+41' },
  { code: 'ES', name: 'Espagne', dial: '+34' },
  { code: 'IT', name: 'Italie', dial: '+39' },
  { code: 'PT', name: 'Portugal', dial: '+351' },
];

type Country = (typeof COUNTRIES)[number];

// A stored number is "+32 470123456"; an older one typed by hand ("0470 12 34 56") is read as Belgian.
function split(value: string): { country: Country; national: string } {
  const compact = value.replace(/[\s./-]/g, '');
  const country = [...COUNTRIES].sort((a, b) => b.dial.length - a.dial.length).find((c) => compact.startsWith(c.dial));
  if (country !== undefined) return { country, national: compact.slice(country.dial.length) };
  return { country: COUNTRIES[0], national: compact.replace(/^0/, '') };
}

// The number with its country code, "" while empty. The leading 0 of a national number is dropped, as in "+32 470…".
function join(country: Country, national: string): string {
  const digits = national.replace(/\D/g, '').replace(/^0/, '');
  return digits === '' ? '' : `${country.dial} ${digits}`;
}

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
  error?: string;
};

// The app's phone field: the country code chosen in a list, Belgium first, then the number on the phone pad.
export function PhoneField({ label, value, onChange, autoFocus, error }: Props) {
  const initial = split(value);
  const [country, setCountry] = useState(initial.country);
  const [national, setNational] = useState(initial.national);
  const [picking, setPicking] = useState(false);
  const [focused, setFocused] = useState(false);
  const { bottom } = useSafeAreaInsets();

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.field, focused && styles.focused, error !== undefined && styles.invalid]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Indicatif ${country.name} ${country.dial}, changer de pays`}
          onPress={() => setPicking(true)}
          style={({ pressed }) => [styles.country, pressed && styles.pressed]}
        >
          <Text style={styles.code}>{country.code}</Text>
          <Text style={styles.dial}>{country.dial}</Text>
          <Ionicons name="chevron-down" size={16} color={colors.muted} />
        </Pressable>
        <TextInput
          accessibilityLabel={label}
          value={national}
          onChangeText={(text) => {
            setNational(text);
            onChange(join(country, text));
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          autoFocus={autoFocus}
          keyboardType="phone-pad"
          autoComplete="tel-national"
          textContentType="telephoneNumber"
          placeholder={country.code === 'BE' ? '470 12 34 56' : 'Numéro'}
          placeholderTextColor={colors.muted}
          selectionColor={colors.primary}
          style={styles.input}
        />
      </View>
      {error !== undefined && (
        <Text role="alert" style={styles.error}>
          {error}
        </Text>
      )}

      <Modal visible={picking} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setPicking(false)}>
        <View style={[styles.sheet, { paddingBottom: bottom }]}>
          <View style={styles.sheetHeader}>
            <Text role="heading" style={styles.sheetTitle}>
              Pays
            </Text>
            <Pressable accessibilityRole="button" hitSlop={space.m} onPress={() => setPicking(false)}>
              <Text style={styles.sheetClose}>Fermer</Text>
            </Pressable>
          </View>
          <FlatList
            data={COUNTRIES}
            keyExtractor={(item) => item.code}
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="button"
                aria-selected={item.code === country.code}
                onPress={() => {
                  setCountry(item);
                  onChange(join(item, national));
                  setPicking(false);
                }}
                style={({ pressed }) => [styles.option, pressed && styles.pressed]}
              >
                <Text style={styles.optionName}>{item.name}</Text>
                <Text style={styles.optionDial}>{item.dial}</Text>
                {item.code === country.code && <Ionicons name="checkmark" size={22} color={colors.primary} />}
              </Pressable>
            )}
          />
        </View>
      </Modal>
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
  field: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'stretch',
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: radius.m,
    backgroundColor: colors.surfaceAlt,
  },
  focused: {
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  invalid: {
    borderColor: colors.error,
  },
  country: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.m,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.border,
  },
  pressed: {
    opacity: 0.6,
  },
  code: {
    fontFamily: fonts.semibold,
    fontSize: textSize.small,
    color: colors.muted,
  },
  dial: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    color: colors.text,
  },
  input: {
    flex: 1,
    paddingHorizontal: space.m,
    fontFamily: fonts.regular,
    fontSize: 17,
    color: colors.text,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
  sheet: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: space.l,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  sheetTitle: {
    fontFamily: fonts.bold,
    fontSize: 18,
    color: colors.text,
  },
  sheetClose: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.primary,
  },
  option: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.l,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  optionName: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 17,
    color: colors.text,
  },
  optionDial: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.muted,
  },
});
