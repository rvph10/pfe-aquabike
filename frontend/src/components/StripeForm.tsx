import { StyleSheet, Text } from 'react-native';

import { colors, fonts } from '../theme';

// The web version, with Stripe's payment form, is in StripeForm.web.tsx.
export type StripeFormProps = {
  clientSecret: string;
};

// Stripe's form needs a web page: on the phone app, paying online is not available yet.
export function StripeForm(_props: StripeFormProps) {
  return <Text style={styles.text}>Le paiement en ligne se fait pour l'instant depuis le site web.</Text>;
}

const styles = StyleSheet.create({
  text: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
  },
});
