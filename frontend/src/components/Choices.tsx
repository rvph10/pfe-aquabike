import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts, sizes, space } from '../theme';

export function Choices({
  label,
  choices,
  value,
  onChange,
  error,
}: {
  label: string;
  choices: { key: number; label: string }[];
  value: number | undefined;
  onChange: (value: number) => void;
  error?: string;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View role="radiogroup" accessibilityLabel={label} style={styles.choices}>
        {choices.map((choice) => {
          const checked = choice.key === value;
          return (
            <Pressable
              key={choice.key}
              accessibilityRole="radio"
              aria-checked={checked}
              onPress={() => onChange(choice.key)}
              style={[styles.choice, checked && styles.choiceChecked]}
            >
              <Text style={[styles.choiceLabel, checked && styles.choiceLabelChecked]}>{choice.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {error !== undefined && (
        <Text role="alert" style={styles.error}>
          {error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    gap: space.s,
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
  },
  choices: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.s,
  },
  choice: {
    minHeight: sizes.touch,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  choiceChecked: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  choiceLabel: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
  },
  choiceLabelChecked: {
    color: colors.surface,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
});
