import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, fonts, sizes, space } from '../theme';
import { isActive } from './isActive';

// Outlined in red, so it reads as an action that removes something, not as a status tag.
export function CancelButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={(state) => [styles.button, isActive(state) && styles.buttonActive]}>
      {(state) => <Text style={[styles.label, isActive(state) && styles.labelActive]}>{label}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignSelf: 'flex-start',
    minHeight: sizes.touch,
    justifyContent: 'center',
    paddingHorizontal: space.m,
    borderWidth: sizes.border,
    borderColor: colors.error,
    backgroundColor: colors.surface,
  },
  buttonActive: {
    backgroundColor: colors.error,
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.error,
  },
  labelActive: {
    color: colors.surface,
  },
});
