import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts, sizes, space, textSize } from '../theme';
import { isActive } from './isActive';

// One choice among a few, all in view: a period, a filter.
export function Chips<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View role="radiogroup" accessibilityLabel={label} style={styles.chips}>
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            aria-checked={checked}
            onPress={() => onChange(option.value)}
            style={(state) => [styles.chip, checked ? styles.checked : isActive(state) && styles.hovered]}
          >
            <Text style={[styles.label, checked && styles.labelChecked]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.s,
  },
  chip: {
    minHeight: sizes.touch,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  checked: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  hovered: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceAlt,
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: textSize.small,
    color: colors.primary,
  },
  labelChecked: {
    color: colors.surface,
  },
});
