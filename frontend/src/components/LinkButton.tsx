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
      // `hovered` only exists on web.
      style={(state) => [styles.base, (state.pressed || (state as { hovered?: boolean }).hovered === true) && styles.active]}
    >
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // The padding and the negative margin keep the label aligned with the text around it.
  base: {
    minHeight: sizes.touch,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: space.xs,
    marginHorizontal: -space.xs,
  },
  active: {
    backgroundColor: colors.surfaceAlt,
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
    textDecorationLine: 'underline',
  },
});
