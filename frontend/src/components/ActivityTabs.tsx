import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ActivityPicker } from './ActivityPicker';
import { isActive } from './isActive';
import { colors, fonts, sizes, space } from '../theme';

// Past this count the buttons would fill several lines: the activities go in a dropdown list instead.
const MAX_BUTTONS = 5;

// `all` adds a first button for every activity at once, given as null.
type Props = { activities: string[] } & (
  | { all?: false; value: string | undefined; onChange: (activity: string) => void }
  | { all: true; value: string | null; onChange: (activity: string | null) => void }
);

// One button per activity, for screens that show one activity at a time.
export function ActivityTabs(props: Props) {
  const { activities } = props;
  const value = props.value ?? null;
  const choose = (name: string | null) => {
    if (props.all) props.onChange(name);
    else if (name !== null) props.onChange(name);
  };

  if (activities.length > MAX_BUTTONS) {
    return (
      <View style={styles.picker}>
        <ActivityPicker activities={activities} value={value} all={props.all === true} onChange={choose} />
      </View>
    );
  }

  const options: { label: string; name: string | null }[] = [
    ...(props.all ? [{ label: 'Toutes', name: null }] : []),
    ...activities.map((name) => ({ label: name, name })),
  ];
  return (
    <View role="radiogroup" accessibilityLabel="Activités" style={styles.chips}>
      {options.map(({ label, name }) => {
        const checked = name === value;
        return (
          <Pressable
            key={label}
            accessibilityRole="radio"
            aria-checked={checked}
            onPress={() => choose(name)}
            style={(state) => [styles.chip, checked ? styles.chipChecked : isActive(state) && styles.chipHovered]}
          >
            <Text style={[styles.chipLabel, checked && styles.chipLabelChecked]}>{label}</Text>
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
