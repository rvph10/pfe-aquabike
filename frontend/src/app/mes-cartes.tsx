import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { AppHeader } from '../components/AppHeader';
import { Button } from '../components/Button';
import { LinkButton } from '../components/LinkButton';
import { Paragraph } from '../components/Paragraph';
import { Tag } from '../components/Tag';
import { Title } from '../components/Title';
import { colors, fonts, sizes, space } from '../theme';
import { toLongDate } from '../utils/dates';

const WIDE = 900;
const MAX_WIDTH = 1200;

type Card = {
  id: number;
  activite: string;
  formule: string;
  statut: 'actif' | 'en_file' | 'en_attente_paiement';
  nbSeances: number | null;
  seancesRestantes: number | null;
  dateDebut: string | null;
  dateFin: string | null;
};

// C5 (UC08): one card per active pass, so a client with Aquabike and Aquapower sees both.
export default function MyCards() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const [cards, setCards] = useState<Card[]>();
  const [loadError, setLoadError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<Card[]>('/abonnements', { signal: controller.signal }).then(
        (data) => {
          setCards(data);
          setLoadError(undefined);
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setLoadError(failure.message);
        },
      );
      return () => controller.abort();
    }, [attempt]),
  );

  const active = cards?.filter((card) => card.statut === 'actif') ?? [];
  const waiting = cards?.filter((card) => card.statut !== 'actif') ?? [];

  return (
    <View style={styles.root}>
      <AppHeader />
      <ScrollView style={styles.scroll} contentContainerStyle={[styles.page, styles.content]}>
        <Title>Mes cartes</Title>

        {loadError !== undefined && cards === undefined ? (
          <View style={styles.column}>
            <Text role="alert" style={styles.error}>
              {loadError}
            </Text>
            <LinkButton label="Réessayer" onPress={() => setAttempt((count) => count + 1)} />
          </View>
        ) : cards === undefined ? (
          <Paragraph>Chargement de vos cartes…</Paragraph>
        ) : (
          <View style={[styles.layout, wide && styles.layoutWide]}>
            <View style={[styles.column, wide && styles.main]}>
              {active.length === 0 ? (
                <View style={styles.none}>
                  <Text style={styles.noneTitle}>Aucune carte active</Text>
                  <Paragraph>Choisissez une formule pour réserver vos séances.</Paragraph>
                </View>
              ) : (
                active.map((card) => <ActiveCard key={card.id} card={card} />)
              )}
            </View>

            <View style={[styles.column, wide && styles.aside]}>
              {waiting.map((card) => (
                <View key={card.id} style={styles.waiting}>
                  <Tag label={card.statut === 'en_file' ? 'En attente' : 'Paiement en cours'} tone="neutral" />
                  <Text style={styles.waitingTitle}>
                    {card.activite} · {card.formule}
                  </Text>
                  <Text style={styles.small}>
                    {card.statut === 'en_file'
                      ? 'Démarre quand votre carte actuelle est épuisée ou expirée.'
                      : 'Active dès que votre paiement en ligne est confirmé.'}
                  </Text>
                </View>
              ))}
              <Button label="Acheter une formule" onPress={() => router.navigate('/')} />
              <Pressable accessibilityRole="link" onPress={() => router.navigate('/declarer-maladie')} style={styles.sick}>
                <Text style={styles.sickTitle}>Malade ?</Text>
                <Text style={styles.sickText}>Faites prolonger votre carte avec un certificat</Text>
              </Pressable>
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function ActiveCard({ card }: { card: Card }) {
  const unlimited = card.nbSeances === null || card.seancesRestantes === null;

  return (
    <View style={styles.card}>
      <Tag label="Active" />
      <Text style={styles.activity}>{card.activite}</Text>
      <Text style={styles.onPrimary}>{card.formule}</Text>

      {unlimited ? (
        <Text style={[styles.onPrimary, styles.unlimited]}>Séances illimitées</Text>
      ) : (
        <>
          <View style={styles.count}>
            <Text style={styles.remaining}>{card.seancesRestantes}</Text>
            <Text style={styles.countLabel}>
              {card.seancesRestantes === 1 ? 'séance restante' : 'séances restantes'} sur {card.nbSeances}
            </Text>
          </View>
          <View
            style={styles.bar}
            accessibilityLabel={`${card.seancesRestantes} séances restantes sur ${card.nbSeances}`}
            importantForAccessibility="no-hide-descendants"
          >
            {Array.from({ length: card.nbSeances! }, (_, index) => (
              <View key={index} style={[styles.segment, index < card.seancesRestantes! && styles.segmentLeft]} />
            ))}
          </View>
        </>
      )}

      <Text style={[styles.onPrimary, styles.validity]}>
        {card.dateFin !== null ? `Valable jusqu'au ${toLongDate(card.dateFin)}` : 'Démarre à votre première réservation'}
      </Text>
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
    gap: space.xl,
    paddingTop: space.xxxl,
    paddingBottom: space.huge,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.error,
  },
  layout: {
    gap: space.xl,
  },
  layoutWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  column: {
    gap: space.m,
  },
  main: {
    flex: 1.3,
  },
  aside: {
    flex: 1,
  },
  none: {
    gap: space.s,
    padding: space.xl,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  noneTitle: {
    fontFamily: fonts.bold,
    fontSize: 17,
    color: colors.text,
  },
  card: {
    gap: space.s,
    padding: space.xxl,
    backgroundColor: colors.primary,
  },
  activity: {
    marginTop: space.s,
    fontFamily: fonts.extrabold,
    fontSize: 22,
    textTransform: 'uppercase',
    color: colors.surface,
  },
  onPrimary: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.surface,
  },
  unlimited: {
    marginTop: space.m,
    fontFamily: fonts.extrabold,
    fontSize: 22,
    color: colors.accent,
  },
  count: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: space.m,
    marginTop: space.m,
  },
  remaining: {
    fontFamily: fonts.extrabold,
    fontSize: 88,
    lineHeight: 88,
    color: colors.accent,
  },
  countLabel: {
    fontFamily: fonts.regular,
    fontSize: 18,
    color: colors.surface,
  },
  bar: {
    flexDirection: 'row',
    gap: 6,
    marginTop: space.m,
  },
  segment: {
    flex: 1,
    height: 12,
    backgroundColor: colors.primaryDark,
  },
  segmentLeft: {
    backgroundColor: colors.accent,
  },
  validity: {
    marginTop: space.m,
  },
  waiting: {
    gap: space.xs,
    padding: space.xl,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  waitingTitle: {
    marginTop: space.s,
    fontFamily: fonts.bold,
    fontSize: 17,
    color: colors.text,
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 22,
    color: colors.muted,
  },
  sick: {
    gap: space.xs,
    paddingVertical: space.l,
    paddingHorizontal: space.xl,
    borderWidth: 2,
    borderColor: colors.primary,
  },
  sickTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 16,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  sickText: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
    textDecorationLine: 'underline',
  },
});
