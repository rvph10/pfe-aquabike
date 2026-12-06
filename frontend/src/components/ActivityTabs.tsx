import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ActivityPicker } from './ActivityPicker';
import { isActive } from './isActive';
import { colors, fonts, sizes, space } from '../theme';

// Past this count the buttons would fill several lines: the activities go in a dropdown list instead.
const MAX_BUTTONS = 5;

// One button per activity, for screens that show one activity at a time.
export function ActivityTabs({
  activities,
  value,
  onChange,
}: {
  activities: string[];
  value: string | undefined;
  onChange: (activity: string) => void;
}) {
  if (activities.length > MAX_BUTTONS) {
    return (
      <View style={styles.picker}>
        <ActivityPicker activities={activities} value={value ?? null} all={false} onChange={(name) => name !== null && onChange(name)} />
      </View>
    );
  }

  return (
    <View role="radiogroup" accessibilityLabel="Activités" style={styles.chips}>
      {activities.map((name) => {
        const checked = name === value;
        return (
          <Pressable
            key={name}
            accessibilityRole="radio"
            aria-checked={checked}
            onPress={() => onChange(name)}
            style={(state) => [styles.chip, checked ? styles.chipChecked : isActive(state) && styles.chipHovered]}
          >
            <Text style={[styles.chipLabel, checked && styles.chipLabelChecked]}>{name}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  // Above what follows, so the open list covers it.
  picker: {
    zIndex: 1,
  },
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
  chipChecked: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  chipHovered: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceAlt,
  },
  chipLabel: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
  },
  chipLabelChecked: {
    color: colors.surface,
  },
});
