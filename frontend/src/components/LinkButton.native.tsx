import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, fonts, sizes } from '../theme';

type Props = {
  label: string;
  onPress: () => void;
};

// The app's text button: coloured like the phone's own, dimmed while pressed, no underline.
export function LinkButton({ label, onPress }: Props) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={4} style={({ pressed }) => [styles.base, pressed && styles.pressed]}>
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: sizes.touch,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  pressed: {
    opacity: 0.5,
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.primary,
  },
});
