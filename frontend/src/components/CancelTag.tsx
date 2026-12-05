import { Platform, Pressable, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';

import { colors, fonts, sizes, space } from '../theme';

// CSS transitions only exist on the web; React Native's style types do not know them.
const transition = (
  Platform.OS === 'web' ? { transitionProperty: 'transform, opacity, background-color', transitionDuration: '180ms' } : {}
) as ViewStyle & TextStyle;

// The "Annulable" tag is also the button: on hover it turns red and "Annuler" slides in.
// Both words stay laid out, so the tag keeps the width of the longer one.
export function CancelTag({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Annuler la réservation" onPress={onPress} style={styles.button}>
      {(state) => {
        const active = state.pressed || (state as { hovered?: boolean }).hovered === true;
        return (
          <View style={[styles.tag, transition, active && styles.tagActive]}>
            <Text style={[styles.label, transition, active && styles.labelAbove]}>Annulable</Text>
            <Text style={[styles.label, styles.labelOver, transition, !active && styles.labelBelow]}>Annuler</Text>
          </View>
        );
      }}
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
  tag: {
    overflow: 'hidden',
    backgroundColor: colors.accent,
  },
  tagActive: {
    backgroundColor: colors.error,
  },
  label: {
    paddingHorizontal: space.s,
    paddingVertical: space.xs,
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  labelAbove: {
    opacity: 0,
    transform: [{ translateY: -space.m }],
  },
  labelOver: {
    position: 'absolute',
    left: 0,
    right: 0,
    textAlign: 'center',
    color: colors.surface,
  },
  labelBelow: {
    opacity: 0,
    transform: [{ translateY: space.m }],
  },
});
