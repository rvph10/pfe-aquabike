import { StyleSheet, Text, useWindowDimensions } from 'react-native';

import { colors, fonts } from '../theme';

const WIDE_SCREEN = 768;

export function Title({ children, color = colors.primary }: { children: string; color?: string }) {
  const { width } = useWindowDimensions();
  const size = width >= WIDE_SCREEN ? 54 : 38;

  return (
    <Text role="heading" style={[styles.title, { fontSize: size, lineHeight: size, color }]}>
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
