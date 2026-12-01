import { StyleSheet, Text } from 'react-native';

import { colors, fonts, space } from '../theme';

export function Tag({ label }: { label: string }) {
  return <Text style={styles.tag}>{label}</Text>;
}

const styles = StyleSheet.create({
  tag: {
    alignSelf: 'flex-start',
    paddingHorizontal: space.s,
    paddingVertical: space.xs,
    backgroundColor: colors.accent,
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.primary,
  },
});
