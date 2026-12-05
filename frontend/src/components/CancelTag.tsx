import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, fonts, sizes, space } from '../theme';
import { isActive } from './isActive';

// A tag-sized cancel button: it turns red on hover or press.
export function CancelTag({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Annuler la réservation" onPress={onPress} style={styles.button}>
      {(state) => <Text style={[styles.label, isActive(state) && styles.labelActive]}>Annuler</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // A tag-sized label inside a touch-sized button.
  button: {
    alignSelf: 'flex-start',
    minHeight: sizes.touch,
    justifyContent: 'center',
  },
  label: {
    paddingHorizontal: space.s,
    paddingVertical: space.xs,
    backgroundColor: colors.accent,
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  labelActive: {
    backgroundColor: colors.error,
    color: colors.surface,
  },
});
