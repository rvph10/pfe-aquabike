import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { colors, fonts, space } from '../theme';
import type { StripeFormProps } from './StripeForm';

// Stripe requires its script to come from js.stripe.com, never from the app's bundle.
const SCRIPT_URL = 'https://js.stripe.com/dahlia/stripe.js';
const publishableKey = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY;

type ConfirmActions = { confirm: (options: { formConfirmEvent: unknown }) => Promise<unknown> };
type CheckoutForm = { mount: (element: HTMLElement) => void; on: (event: 'confirm', handler: (event: unknown) => void) => void };
type Checkout = {
  createForm: (options: { layout: 'expanded' }) => CheckoutForm;
  loadActions: () => Promise<{ type: 'success'; actions: ConfirmActions } | { type: 'error'; error: { message: string } }>;
};
type StripeJs = (key: string, options: { locale: string }) => {
  initCheckoutFormSdk: (options: { clientSecret: string; appearance: object }) => Checkout;
};

declare global {
  interface Window {
    Stripe?: StripeJs;
  }
}

let script: Promise<StripeJs> | undefined;

function loadStripe(): Promise<StripeJs> {
  script ??= new Promise((resolve, reject) => {
    const element = document.createElement('script');
    element.src = SCRIPT_URL;
    element.onload = () => resolve(window.Stripe!);
    element.onerror = () => {
      // Lets the next attempt load it again.
      script = undefined;
      element.remove();
      reject(new Error('stripe_js'));
    };
    document.head.appendChild(element);
  });
  return script;
}

// Same look as the rest of the app: square corners and the Kineline colours.
const appearance = {
  theme: 'stripe',
  labels: 'auto',
  inputs: 'spaced',
  variables: {
    borderRadius: '0px',
    colorBackground: colors.surface,
    colorPrimary: colors.primary,
    colorDanger: colors.error,
    colorText: colors.text,
    fontSizeBase: '16px',
    spacingUnit: '4px',
  },
};

// Stripe's payment form inside the page. Every payment method ends on /paiement-reussi.
export function StripeForm({ clientSecret }: StripeFormProps) {
  const container = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (publishableKey === undefined) {
      setError("Le paiement en ligne n'est pas disponible pour le moment.");
      return;
    }
    let cancelled = false;
    setReady(false);
    setError(undefined);
    loadStripe()
      .then(async (Stripe) => {
        if (cancelled || container.current === null) return;
        container.current.replaceChildren();
        const checkout = Stripe(publishableKey, { locale: 'fr' }).initCheckoutFormSdk({ clientSecret, appearance });
        const form = checkout.createForm({ layout: 'expanded' });
        form.mount(container.current);
        const loaded = await checkout.loadActions();
        if (cancelled) return;
        if (loaded.type === 'error') {
          setError(loaded.error.message);
          return;
        }
        // The form shows card and bank errors itself; this only catches what stops it from trying.
        form.on('confirm', (event) => {
          loaded.actions.confirm({ formConfirmEvent: event }).catch(() => setError("Le paiement n'a pas pu être envoyé. Réessayez."));
        });
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setError('Impossible de charger le formulaire de paiement. Vérifiez votre connexion.');
      });
    return () => {
      cancelled = true;
    };
  }, [clientSecret]);

  return (
    <View style={styles.root}>
      {!ready && error === undefined && <ActivityIndicator color={colors.primary} accessibilityLabel="Chargement du paiement" />}
      {error !== undefined && (
        <Text role="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <div ref={container} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: space.m,
    padding: space.l,
    backgroundColor: colors.surface,
  },
  error: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.error,
  },
});
