import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts, sizes, space } from '../theme';

// Hovered on a computer, pressed on a phone. `hovered` only exists on web.
function isActive(state: { pressed: boolean; hovered?: boolean }): boolean {
  return state.pressed || state.hovered === true;
}

export function ActivityPicker({
  activities,
  value,
  onChange,
}: {
  activities: string[];
  value: string | null;
  onChange: (activity: string | null) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const options: { label: string; value: string | null }[] = [
    { label: 'Toutes les activités', value: null },
    ...activities.map((name) => ({ label: name, value: name })),
  ];

  return (
    <View style={styles.filter}>
      <Text style={styles.label}>Activité</Text>
      <View style={styles.anchor}>
        <Pressable
          accessibilityRole="combobox"
          accessibilityLabel="Activité"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded(!expanded)}
          style={(state) => [styles.field, styles.picker, (expanded || isActive(state)) && styles.fieldFocused]}
        >
          <Text style={styles.fieldText}>{value ?? 'Toutes les activités'}</Text>
          <View style={[styles.chevron, expanded && styles.chevronUp]} />
        </Pressable>
        {expanded && (
          <View role="list" style={styles.options}>
            {options.map((option) => {
              const isSelected = option.value === value;
              return (
                <Pressable
                  key={option.label}
                  role="option"
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => {
                    onChange(option.value);
                    setExpanded(false);
                  }}
                  style={(state) => [styles.option, isActive(state) && styles.optionHovered]}
                >
                  <Text style={[styles.optionLabel, isSelected && styles.optionLabelSelected]}>{option.label}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  filter: {
    maxWidth: 480,
    gap: space.s,
  },
  anchor: {
    position: 'relative',
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
  },
  field: {
    height: sizes.control,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  fieldFocused: {
    borderColor: colors.primary,
  },
  picker: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fieldText: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.text,
  },
  chevron: {
    width: 9,
    height: 9,
    marginBottom: space.xs,
    borderRightWidth: 2,
    borderBottomWidth: 2,
    borderColor: colors.primary,
    transform: [{ rotate: '45deg' }],
  },
  chevronUp: {
    marginBottom: 0,
    marginTop: space.xs,
    transform: [{ rotate: '225deg' }],
  },
  options: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    marginTop: space.xs,
    borderWidth: sizes.border,
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  option: {
    minHeight: sizes.touch,
    justifyContent: 'center',
    paddingHorizontal: space.l,
  },
  optionHovered: {
    backgroundColor: colors.surfaceAlt,
  },
  optionLabel: {
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.text,
  },
  optionLabelSelected: {
    fontFamily: fonts.semibold,
    color: colors.primary,
  },
});
