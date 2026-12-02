import { ReactNode } from 'react';
import { Image, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { colors, fonts, space } from '../theme';
import { CoverImage } from './CoverImage';

const WIDE = 900;
const PHOTO = require('../../assets/images/bassin.jpg');
const PHOTO_RATIO = 1000 / 1250;

// Form on the left and pool photo on the right; the photo moves on top on phones.
export function AuthLayout({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;

  return (
    <View style={[styles.root, wide && styles.rootWide]}>
      {!wide && (
        <View style={styles.banner}>
          <CoverImage source={PHOTO} aspectRatio={PHOTO_RATIO} focusY={0.72} />
          <View style={styles.bannerLogo}>
            <Logo height={24} />
          </View>
        </View>
      )}

      <ScrollView style={styles.main} contentContainerStyle={[styles.content, wide && styles.contentWide]} keyboardShouldPersistTaps="handled">
        {wide && <Logo height={32} />}
        <View style={styles.form}>{children}</View>
        {footer}
      </ScrollView>

      {wide && (
        <View style={styles.photo}>
          <CoverImage source={PHOTO} aspectRatio={PHOTO_RATIO} focusY={0.75} />
          <View style={styles.caption}>
            <Text style={styles.captionTitle}>Réservez, annulez, prenez la place libérée.</Text>
            <View style={styles.activities}>
              {['Aquabike', 'Aquagym senior', 'Aquapower'].map((name) => (
                <Text key={name} style={styles.activity}>
                  {name}
                </Text>
              ))}
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

function Logo({ height }: { height: number }) {
  return (
    <Image
      source={require('../../assets/images/logo.png')}
      accessibilityLabel="Kineline"
      style={{ height, width: height * (600 / 121) }}
      resizeMode="contain"
    />
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  rootWide: {
    flexDirection: 'row',
  },
  banner: {
    height: 220,
    overflow: 'hidden',
    justifyContent: 'flex-end',
    backgroundColor: colors.primarySoft,
  },
  bannerLogo: {
    alignSelf: 'flex-start',
    paddingTop: space.l,
    paddingHorizontal: space.xl,
    backgroundColor: colors.surface,
  },
  main: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    gap: space.xxl,
    padding: space.xl,
  },
  contentWide: {
    justifyContent: 'space-between',
    paddingVertical: space.xxxl,
    paddingHorizontal: 88,
  },
  form: {
    width: '100%',
    maxWidth: 432,
    gap: space.xxl,
  },
  photo: {
    flex: 1,
    overflow: 'hidden',
    justifyContent: 'flex-end',
    backgroundColor: colors.primarySoft,
  },
  caption: {
    maxWidth: 440,
    gap: space.l,
    paddingVertical: 40,
    paddingHorizontal: 40,
    backgroundColor: colors.primary,
  },
  captionTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 26,
    lineHeight: 30,
    textTransform: 'uppercase',
    color: colors.surface,
  },
  activities: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.l,
  },
  activity: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.accent,
  },
});
