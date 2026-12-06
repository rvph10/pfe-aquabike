import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { useCart } from '../cart/CartProvider';
import { AppHeader } from '../components/AppHeader';
import { Button } from '../components/Button';
import { CartButtonSpacer } from '../components/CartButton';
import { LinkButton } from '../components/LinkButton';
import { Paragraph } from '../components/Paragraph';
import { Tag } from '../components/Tag';
import { Title } from '../components/Title';
import { colors, fonts, sizes, space } from '../theme';
import { formatPrice } from '../utils/prices';

const MAX_WIDTH = 720;
const POLL_MS = 2000;
const MAX_POLLS = 15;

type Statut = {
  statut: 'en_attente' | 'valide' | 'annule';
  total: number;
  cartes: { abonnementId: number; activite: string; formule: string; prix: number }[];
};

// Stripe sends the client here after paying. The webhook may arrive a little later than the client,
// so the order is read again every two seconds until it is confirmed.
export default function PaymentDone() {
  const router = useRouter();
  const { ref } = useLocalSearchParams<{ ref?: string }>();
  const { clear } = useCart();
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

  const waiting = order === undefined || (order.statut === 'en_attente' && polls < MAX_POLLS);

  return (
    <View style={styles.root}>
      <AppHeader />
      <ScrollView style={styles.scroll} contentContainerStyle={[styles.page, styles.content]} contentInsetAdjustmentBehavior="automatic">
        {ref === undefined ? (
          <Missing onHome={() => router.navigate('/')} />
        ) : error !== undefined && order === undefined ? (
          <View style={styles.column}>
            <Title>Paiement</Title>
            <Text role="alert" style={styles.error}>
              {error}
            </Text>
            <LinkButton
              label="Réessayer"
              onPress={() => {
                setError(undefined);
                setPolls(0);
              }}
            />
          </View>
        ) : paid ? (
          <View style={styles.column}>
            <Tag label="Paiement validé" />
            <Title>Merci !</Title>
            <Paragraph>Vos cartes sont actives. Leur validité commence à votre première réservation.</Paragraph>
            <View style={styles.box}>
              {order.cartes.map((carte) => (
                <View key={carte.abonnementId} style={styles.line}>
                  <View style={styles.lineText}>
                    <Text style={styles.activity}>{carte.activite}</Text>
                    <Text style={styles.name}>{carte.formule}</Text>
                  </View>
                  <Text style={styles.price}>{formatPrice(carte.prix)}</Text>
                </View>
              ))}
              <View style={styles.total}>
                <Text style={styles.totalLabel}>Total payé</Text>
                <Text style={styles.price}>{formatPrice(order.total)}</Text>
              </View>
            </View>
            <Button label="Réserver une séance" onPress={() => router.replace('/planning')} />
            <LinkButton label="Voir mes cartes" onPress={() => router.replace('/mes-cartes')} />
          </View>
        ) : order?.statut === 'annule' ? (
          <View style={styles.column}>
            <Title>Paiement non abouti</Title>
            <Paragraph>Le paiement a expiré ou a été refusé. Rien n'a été débité, et votre panier est gardé.</Paragraph>
            <Button label="Revenir au récapitulatif" onPress={() => router.replace('/paiement')} />
          </View>
        ) : waiting ? (
          <View style={styles.column}>
            <Title>Paiement en cours</Title>
            <View style={styles.waiting}>
              <ActivityIndicator color={colors.primary} />
              <Paragraph>Nous confirmons votre paiement auprès de Stripe…</Paragraph>
            </View>
          </View>
        ) : (
          <View style={styles.column}>
            <Title>Paiement en cours</Title>
            <Paragraph>
              La confirmation prend plus de temps que prévu. Vos cartes apparaîtront dans Mes cartes dès que Stripe aura confirmé le
              paiement.
            </Paragraph>
            <Button label="Voir mes cartes" onPress={() => router.replace('/mes-cartes')} />
          </View>
        )}
        <CartButtonSpacer />
      </ScrollView>
    </View>
  );
}

function Missing({ onHome }: { onHome: () => void }) {
  return (
    <View style={styles.column}>
      <Title>Commande introuvable</Title>
      <Paragraph>Ce lien de paiement est incomplet.</Paragraph>
      <LinkButton label="Retour à l'accueil" onPress={onHome} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  scroll: {
    flex: 1,
  },
  page: {
    width: '100%',
    maxWidth: MAX_WIDTH,
    alignSelf: 'center',
    paddingHorizontal: space.xl,
  },
  content: {
    paddingTop: space.xxxl,
    paddingBottom: space.huge,
  },
  column: {
    gap: space.xl,
  },
  waiting: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
  },
  box: {
    padding: space.xl,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.m,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  lineText: {
    flex: 1,
  },
  activity: {
    fontFamily: fonts.extrabold,
    fontSize: 18,
    color: colors.primary,
  },
  name: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.text,
  },
  price: {
    fontFamily: fonts.extrabold,
    fontSize: 22,
    color: colors.primary,
  },
  total: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: space.m,
  },
  totalLabel: {
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.text,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.error,
  },
});
