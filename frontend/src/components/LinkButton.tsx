import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, fonts, sizes, space } from '../theme';

type Props = {
  label: string;
  onPress: () => void;
};

export function LinkButton({ label, onPress }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={(state) => [styles.base, isActive(state) && styles.active]}
    >
      {(state) => <Text style={[styles.label, isActive(state) && styles.activeLabel]}>{label}</Text>}
    </Pressable>
  );
}

// `hovered` only exists on web.
function isActive(state: { pressed: boolean; hovered?: boolean }): boolean {
  return state.pressed || state.hovered === true;
}

const styles = StyleSheet.create({
  // The padding and the negative margin keep the label aligned with the text around it.
  base: {
    minHeight: sizes.touch,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: space.s,
    marginHorizontal: -space.s,
  },
  // Inverted like the main button, so the action stands out before the click.
  active: {
    backgroundColor: colors.primary,
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
    textDecorationLine: 'underline',
  },
  activeLabel: {
    color: colors.surface,
  },
});
