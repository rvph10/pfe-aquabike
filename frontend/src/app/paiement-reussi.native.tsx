import { useLocalSearchParams, useRouter } from 'expo-router';
import { ReactNode, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, ApiError } from '../api/client';
import { useCart } from '../cart/CartProvider';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { LinkButton } from '../components/LinkButton';
import { SuccessMark } from '../components/SuccessMark';
import { colors, fonts, radius, space } from '../theme';
import { formatPrice } from '../utils/prices';

const POLL_MS = 2000;
const MAX_POLLS = 15;

type Statut = {
  statut: 'en_attente' | 'valide' | 'annule';
  total: number;
  cartes: { abonnementId: number; activite: string; formule: string; prix: number }[];
};

// The phone version of the page after Stripe's sheet. The webhook may come a little after the client, so the order
// is read again every two seconds until it is confirmed. « Terminer » goes back to where the purchase started:
// the session to book, or the prices.
export default function PaymentDone() {
  const router = useRouter();
  const { ref } = useLocalSearchParams<{ ref?: string }>();
  const { clear } = useCart();
  const { bottom } = useSafeAreaInsets();
  const [order, setOrder] = useState<Statut>();
  const [error, setError] = useState<string>();
  const [polls, setPolls] = useState(0);

  useEffect(() => {
    if (ref === undefined) return;
    if (order !== undefined && order.statut !== 'en_attente') return;
    if (polls >= MAX_POLLS) return;
    const timer = setTimeout(
      () =>
        api<Statut>(`/achats/${encodeURIComponent(ref)}`).then(
          (data) => {
            setOrder(data);
            setError(undefined);
            setPolls((count) => count + 1);
          },
          (e) => {
            setError(e instanceof ApiError ? e.message : 'Une erreur est survenue.');
            setPolls((count) => count + 1);
          },
        ),
      polls === 0 ? 0 : POLL_MS,
    );
    return () => clearTimeout(timer);
  }, [ref, order, polls]);

  const paid = order?.statut === 'valide';
  useEffect(() => {
    if (paid) clear();
  }, [paid, clear]);

  // Once the order is known, a failed poll is retried: only the polls running out end the wait.
  const waiting = ref !== undefined && (order === undefined ? error === undefined : order.statut === 'en_attente' && polls < MAX_POLLS);
  const finish = () => (router.canGoBack() ? router.back() : router.replace('/planning'));

  let body: ReactNode;
  let actions: ReactNode;
  if (paid) {
    body = (
      <>
        <View style={styles.done} accessibilityLiveRegion="polite">
          <SuccessMark />
          <Text role="heading" style={styles.title}>
            Paiement validé
          </Text>
          <Text style={styles.text}>Vos cartes sont prêtes. Elles démarrent à votre première réservation.</Text>
        </View>
        <View style={styles.group}>
          {order.cartes.map((carte) => (
            <View key={carte.abonnementId} style={[styles.row, styles.separator]}>
              <View style={styles.rowText}>
                <Text style={styles.value}>{carte.formule}</Text>
                <Text style={styles.detail}>{carte.activite}</Text>
              </View>
              <Text style={styles.price}>{formatPrice(carte.prix)}</Text>
            </View>
          ))}
          <View style={styles.row}>
            <Text style={[styles.value, styles.rowText]}>Total payé</Text>
            <Text style={styles.total}>{formatPrice(order.total)}</Text>
          </View>
        </View>
      </>
    );
    actions = (
      <>
        <Button label="Terminer" onPress={finish} />
        <LinkButton label="Voir mes cartes" onPress={() => router.replace('/mes-cartes')} />
      </>
    );
  } else if (waiting) {
    body = (
      <View style={styles.done}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text role="heading" style={styles.title}>
          Paiement en cours
        </Text>
        <Text style={styles.text}>Nous confirmons votre paiement auprès de Stripe…</Text>
      </View>
    );
  } else if (order?.statut === 'annule') {
    body = (
      <EmptyState
        picture="cart"
        title="Paiement non abouti"
        text="Le paiement a expiré ou a été refusé. Rien n'a été débité et votre panier est gardé."
      />
    );
    actions = <Button label="Revenir à ma commande" onPress={() => router.replace('/paiement')} />;
  } else if (ref === undefined || (error !== undefined && order === undefined)) {
    body = <EmptyState picture="offline" title="Commande introuvable" text={error ?? 'Ce lien de paiement est incomplet.'} />;
    actions = <Button label="Voir mes cartes" onPress={() => router.replace('/mes-cartes')} />;
  } else {
    body = (
      <EmptyState
        picture="clock"
        title="Confirmation en attente"
        text="La confirmation prend plus de temps que prévu. Vos cartes apparaîtront dans Mes cartes dès que Stripe aura confirmé le paiement."
      />
    );
    actions = <Button label="Voir mes cartes" onPress={() => router.replace('/mes-cartes')} />;
  }

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.page} contentInsetAdjustmentBehavior="automatic">
        {body}
      </ScrollView>
      {actions !== undefined && <View style={[styles.bar, { paddingBottom: space.l + bottom }]}>{actions}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surfaceAlt,
  },
  page: {
    gap: space.xl,
    padding: space.l,
    paddingBottom: space.xxl,
  },
  done: {
    alignItems: 'center',
    gap: space.m,
    paddingTop: space.xl,
  },
  title: {
    fontFamily: fonts.extrabold,
    fontSize: 28,
    color: colors.primary,
    textAlign: 'center',
  },
  text: {
    fontFamily: fonts.regular,
    fontSize: 16,
    lineHeight: 24,
    color: colors.text,
    textAlign: 'center',
  },
  group: {
    borderRadius: radius.l,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.m,
    paddingHorizontal: space.l,
  },
  separator: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  value: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.text,
  },
  detail: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  price: {
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.text,
  },
  total: {
    fontFamily: fonts.extrabold,
    fontSize: 20,
    color: colors.primary,
  },
  bar: {
    gap: space.s,
    paddingTop: space.l,
    paddingHorizontal: space.l,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
});
