import { handleURLCallback, initPaymentSheet, initStripe, PaymentSheetError, presentPaymentSheet } from '@stripe/stripe-react-native';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, fonts, radius, space } from '../theme';
import { formatPrice } from '../utils/prices';
import { Button } from './Button';

// The web version, with Stripe's payment form inside the page, is in StripeForm.web.tsx.
export type StripeFormProps = {
  clientSecret: string;
  reference: string;
  total: number;
};

const publishableKey = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY;

// Where the bank's or Klarna's page sends the client back. src/app/+native-intent.tsx keeps the router off this link.
const returnURL = Linking.createURL('stripe-redirect');

// Same look as the rest of the app: its rounded corners and the Kineline colours.
const appearance = {
  shapes: { borderRadius: radius.m },
  colors: {
    primary: colors.primary,
    background: colors.surface,
    componentBorder: colors.border,
    primaryText: colors.text,
    secondaryText: colors.muted,
    danger: colors.error,
  },
  primaryButton: {
    colors: { background: colors.accent, text: colors.primary },
    shapes: { borderRadius: radius.m },
  },
};

// Stripe's native payment sheet. The webhook activates the cards; the next screen waits for it.
export function StripeForm({ clientSecret, reference, total }: StripeFormProps) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const present = useCallback(async () => {
    setBusy(true);
    setError(undefined);
    const result = await presentPaymentSheet();
    setBusy(false);
    if (result.error === undefined) router.replace({ pathname: '/paiement-reussi', params: { ref: reference } });
    // Closing the sheet keeps the order: the client can open it again.
    else if (result.error.code !== PaymentSheetError.Canceled) setError(result.error.localizedMessage ?? result.error.message);
  }, [reference, router]);

  // The link back from the bank's page closes Stripe's web view on iOS.
  useEffect(() => {
    const subscription = Linking.addEventListener('url', ({ url }) => handleURLCallback(url));
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (publishableKey === undefined) {
      setError("Le paiement en ligne n'est pas disponible pour le moment.");
      return;
    }
    let cancelled = false;
    setReady(false);
    setError(undefined);
    initStripe({ publishableKey, urlScheme: returnURL })
      .then(() => initPaymentSheet({ paymentIntentClientSecret: clientSecret, merchantDisplayName: 'Kineline', appearance, returnURL }))
      .then((result) => {
        if (cancelled) return;
        if (result.error !== undefined) {
          setError(result.error.localizedMessage ?? result.error.message);
          return;
        }
        setReady(true);
        present();
      })
      .catch(() => {
        if (!cancelled) setError('Impossible de charger le paiement. Vérifiez votre connexion.');
      });
    return () => {
      cancelled = true;
    };
  }, [clientSecret, present]);

  return (
    <View style={styles.root}>
      {error !== undefined && (
        <Text role="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <Button label={`Payer ${formatPrice(total)}`} onPress={present} loading={!ready || busy} disabled={publishableKey === undefined} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: space.m,
  },
  error: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.error,
  },
});
