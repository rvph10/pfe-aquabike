import { ReactNode } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { colors, fonts, space, textSize } from '../theme';

const pictures = {
  calendar: require('../../assets/images/empty/calendar.png'),
  cart: require('../../assets/images/empty/cart.png'),
  clock: require('../../assets/images/empty/clock.png'),
  offline: require('../../assets/images/empty/offline.png'),
  rest: require('../../assets/images/empty/rest.png'),
  wallet: require('../../assets/images/empty/wallet.png'),
};

// What a list shows when it has nothing yet: a picture, one line saying why, and the way forward.
export function EmptyState({
  picture,
  title,
  text,
  children,
}: {
  picture: keyof typeof pictures;
  title: string;
  text?: string;
  children?: ReactNode;
}) {
  return (
    <View style={styles.root}>
      <Image source={pictures[picture]} style={styles.picture} accessibilityIgnoresInvertColors importantForAccessibility="no" />
      <View style={styles.text}>
        <Text role="heading" style={styles.title}>
          {title}
        </Text>
        {text !== undefined && <Text style={styles.body}>{text}</Text>}
      </View>
      {children !== undefined && <View style={styles.actions}>{children}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    gap: space.l,
    paddingVertical: space.xl,
  },
  picture: {
    width: 200,
    height: 160,
  },
  text: {
    alignItems: 'center',
    gap: space.s,
    maxWidth: 320,
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 19,
    color: colors.text,
    textAlign: 'center',
  },
  body: {
    fontFamily: fonts.regular,
    fontSize: textSize.body,
    lineHeight: 22,
    color: colors.muted,
    textAlign: 'center',
  },
  actions: {
    alignSelf: 'stretch',
    gap: space.s,
  },
});
