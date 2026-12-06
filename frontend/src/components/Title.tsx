import { StyleSheet, Text, useWindowDimensions } from 'react-native';

import { colors, fonts } from '../theme';

const WIDE_SCREEN = 768;

export function Title({ children, color = colors.primary }: { children: string; color?: string }) {
  const { width } = useWindowDimensions();
  const size = width >= WIDE_SCREEN ? 54 : 38;

  // With a line height equal to the font size, iOS crops the accent of a capital on the first line (RÉSERVEZ).
  return (
    <Text role="heading" style={[styles.title, { fontSize: size, lineHeight: size, paddingTop: size * 0.2, color }]}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  title: {
    fontFamily: fonts.extrabold,
    textTransform: 'uppercase',
  },
});
