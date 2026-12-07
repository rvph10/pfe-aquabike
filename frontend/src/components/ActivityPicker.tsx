import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { isActive } from './isActive';
import { colors, fonts, sizes, space } from '../theme';

// Six and a half options: the cut one shows that a long list scrolls.
const LIST_HEIGHT = sizes.touch * 6.5;

// `all` adds a first choice for every activity at once, shown as null.
export function ActivityPicker({
  activities,
  value,
  all = true,
  onChange,
}: {
  activities: string[];
  value: string | null;
  all?: boolean;
  onChange: (activity: string | null) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const options: { label: string; value: string | null }[] = [
    ...(all ? [{ label: 'Toutes les activités', value: null }] : []),
    ...activities.map((name) => ({ label: name, value: name })),
  ];

  return (
    <View style={styles.filter}>
      <Text style={styles.label}>Activité</Text>
      <View style={styles.anchor}>
        <Pressable
          accessibilityRole="combobox"
          accessibilityLabel="Activité"
          aria-expanded={expanded}
          onPress={() => setExpanded(!expanded)}
          style={(state) => [styles.field, styles.picker, (expanded || isActive(state)) && styles.fieldFocused]}
        >
          <Text style={styles.fieldText}>{value ?? 'Toutes les activités'}</Text>
          <View style={[styles.chevron, expanded && styles.chevronUp]} />
        </Pressable>
        {expanded && (
          <ScrollView role="list" style={styles.options}>
            {options.map((option) => {
              const isSelected = option.value === value;
              return (
                <Pressable
                  key={option.label}
                  role="option"
                  aria-selected={isSelected}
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
          </ScrollView>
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
    maxHeight: LIST_HEIGHT,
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
