import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts, sizes, space, textSize } from '../theme';
import { LinkButton } from './LinkButton';

// The web version, with the browser's time input, is in TimeField.web.tsx.
export type TimeFieldProps = {
  label: string;
  // "18:30", or '' while empty.
  value: string;
  onChange: (value: string) => void;
  error?: string;
  onSubmitEditing?: () => void;
};

// Staff work on the website, but an admin signed in on the app still opens these forms: the system time picker.
function toDate(value: string): Date {
  const [hours, minutes] = (value === '' ? '18:00' : value).split(':').map(Number);
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date;
}

function toTime(date: Date): string {
  return [date.getHours(), date.getMinutes()].map((part) => String(part).padStart(2, '0')).join(':');
}

export function TimeField({ label, value, onChange, error }: TimeFieldProps) {
  const [open, setOpen] = useState(false);
  const options = { value: toDate(value), mode: 'time' as const, is24Hour: true, minuteInterval: 15 as const };

  const press = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({ ...options, onValueChange: (_, date) => onChange(toTime(date)) });
    } else {
      if (value === '') onChange(toTime(options.value));
      setOpen(!open);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={value === '' ? label : `${label}, ${value}`}
        aria-expanded={open}
        onPress={press}
        style={[styles.input, open && styles.focused, error !== undefined && styles.invalid]}
      >
        <Text style={value === '' ? styles.placeholder : styles.value}>{value === '' ? 'Choisir une heure' : value.replace(':', 'h')}</Text>
      </Pressable>
      {open && (
        <>
          <DateTimePicker {...options} display="spinner" locale="fr-BE" onValueChange={(_, date) => onChange(toTime(date))} />
          <LinkButton label="Valider l'heure" onPress={() => setOpen(false)} />
        </>
      )}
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
  input: {
    height: sizes.control,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderWidth: sizes.border,
    borderColor: colors.muted,
    backgroundColor: colors.surface,
  },
  focused: {
    borderColor: colors.primary,
  },
  invalid: {
    borderColor: colors.error,
  },
  value: {
    fontFamily: fonts.regular,
    fontSize: textSize.body,
    color: colors.text,
  },
  placeholder: {
    fontFamily: fonts.regular,
    fontSize: textSize.body,
    color: colors.muted,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.error,
  },
});
