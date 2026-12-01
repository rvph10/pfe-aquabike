import { StyleSheet, Text, useWindowDimensions } from 'react-native';

import { colors, fonts } from '../theme';

const WIDE_SCREEN = 768;

export function Title({ children }: { children: string }) {
  const { width } = useWindowDimensions();
  const size = width >= WIDE_SCREEN ? 54 : 38;

  return (
    <Text role="heading" style={[styles.title, { fontSize: size, lineHeight: size }]}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  title: {
    fontFamily: fonts.extrabold,
    textTransform: 'uppercase',
    color: colors.primary,
  },
});
