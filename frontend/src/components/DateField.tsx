import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts, sizes, space } from '../theme';
import { Day, toLongDate } from '../utils/dates';
import { LinkButton } from './LinkButton';

// The web version, with the browser's calendar, is in DateField.web.tsx.
export type DateFieldProps = {
  label: string;
  value: Day | null;
  onChange: (value: Day) => void;
  minimumDate?: Day;
  maximumDate?: Day;
  // Day the picker opens on while the field is empty.
  initialDate: Day;
  error?: string;
  // See TextField.
  summarized?: boolean;
};

function toDate(day: Day): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
}

function toDay(date: Date): Day {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
}

export function DateField({ label, value, onChange, minimumDate, maximumDate, initialDate, error, summarized }: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const options = {
    value: toDate(value ?? initialDate),
    mode: 'date' as const,
    minimumDate: minimumDate === undefined ? undefined : toDate(minimumDate),
    maximumDate: maximumDate === undefined ? undefined : toDate(maximumDate),
  };

  const press = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({ ...options, onValueChange: (_, date) => onChange(toDay(date)) });
    } else {
      if (value === null) onChange(initialDate);
      setOpen(!open);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={value === null ? label : `${label}, ${toLongDate(value)}`}
        aria-expanded={open}
        onPress={press}
        style={[styles.input, open && styles.focused, error !== undefined && styles.invalid]}
      >
        <Text style={value === null ? styles.placeholder : styles.value}>{value === null ? 'Choisir une date' : toLongDate(value)}</Text>
      </Pressable>
      {open && (
        <>
          <DateTimePicker {...options} display="spinner" locale="fr-BE" onValueChange={(_, date) => onChange(toDay(date))} />
          <LinkButton label="Valider la date" onPress={() => setOpen(false)} />
        </>
      )}
      {error !== undefined && (
        <Text role={summarized ? undefined : 'alert'} style={styles.error}>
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
    fontSize: 16,
    color: colors.text,
  },
  placeholder: {
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.muted,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
});
