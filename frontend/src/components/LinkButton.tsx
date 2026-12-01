import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, fonts, sizes } from '../theme';

type Props = {
  label: string;
  onPress: () => void;
};

export function LinkButton({ label, onPress }: Props) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.base}>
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
  label: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
    textDecorationLine: 'underline',
  },
});
