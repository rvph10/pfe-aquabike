import { StyleSheet, Text, TextProps } from 'react-native';

import { colors, fonts } from '../theme';

export function Paragraph({ style, ...props }: TextProps) {
  return <Text style={[styles.text, style]} {...props} />;
}

const styles = StyleSheet.create({
  text: {
    fontFamily: fonts.regular,
    fontSize: 16,
    lineHeight: 25,
    color: colors.muted,
  },
});
