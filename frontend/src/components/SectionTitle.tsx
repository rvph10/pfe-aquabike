import { StyleSheet, Text } from 'react-native';

import { colors, fonts } from '../theme';

// A small grey heading inside a page: a second table, a group of a list.
export function SectionTitle({ children }: { children: string }) {
  return (
    <Text role="heading" style={styles.title}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  title: {
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.muted,
  },
});
