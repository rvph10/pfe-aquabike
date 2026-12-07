import { StyleSheet, Text } from 'react-native';

import { colors, fonts } from '../theme';

// The app's page title: written as a sentence, the size of the phone's own large titles.
export function Title({ children, color = colors.primary }: { children: string; color?: string }) {
  return (
    <Text role="heading" style={[styles.title, { color }]}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  title: {
    fontFamily: fonts.extrabold,
    fontSize: 30,
    lineHeight: 36,
  },
});
