import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { ReactNode, useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../../api/client';
import { Button } from '../../../components/Button';
import { EmptyState } from '../../../components/EmptyState';
import { isActive } from '../../../components/isActive';
import { colors, fonts, radius, space } from '../../../theme';
import { dayOf, formatShortDate, toLongDate, today } from '../../../utils/dates';
import { formatPrice } from '../../../utils/prices';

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

type Bought = {
  id: number;
  activite: string;
  formule: string;
  statut: Card['statut'] | 'suspendu' | 'epuise' | 'expire' | 'rembourse';
  acheteLe: string;
  montant: number;
  seancesRestantes: number | null;
  dateFin: string | null;
};

// A used-up card stays `actif`, and an ended one until the hourly check marks it `expire`.
function isOver(card: { seancesRestantes: number | null; dateFin: string | null }): boolean {
  return card.seancesRestantes === 0 || (card.dateFin !== null && card.dateFin < today());
}

// Bookings use the card that ends first; a card without dates has not started and comes last.
function byEnd(a: Card, b: Card): number {
  if (a.dateFin === b.dateFin) return 0;
  if (a.dateFin === null) return 1;
  if (b.dateFin === null) return -1;
  return a.dateFin.localeCompare(b.dateFin);
}

const WAITING_ORDER: Record<Card['statut'], number> = { actif: 0, en_file: 1, en_attente_paiement: 2 };

function stateLabel(card: Bought): string {
  switch (card.statut) {
    case 'actif':
      if (card.seancesRestantes === 0) return 'Épuisée';
      return isOver(card) ? 'Expirée' : 'En cours';
    case 'en_file':
      return 'Prochaine carte';
    case 'en_attente_paiement':
      return 'Paiement en cours';
    case 'suspendu':
      return 'Suspendue';
    case 'epuise':
      return 'Épuisée';
    case 'expire':
      return 'Expirée';
    case 'rembourse':
      return 'Remboursée';
  }
}

// The phone version of C5 (UC08): one card per activity, one under the other rather than in a pager, the cards
// waiting their turn under it, then help and the purchases.
export default function MyCards() {
  const router = useRouter();
  const [cards, setCards] = useState<Card[]>();
  const [history, setHistory] = useState<Bought[]>();
  const [loadError, setLoadError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      Promise.all([
        api<Card[]>('/abonnements', { signal: controller.signal }),
        api<Bought[]>('/abonnements/historique', { signal: controller.signal }),
      ])
        .then(
          ([current, bought]) => {
            setCards(current);
            setHistory(bought);
            setLoadError(undefined);
          },
          (failure: ApiError) => {
            if (!controller.signal.aborted) setLoadError(failure.message);
          },
        )
        .finally(() => {
          if (!controller.signal.aborted) setRefreshing(false);
        });
      return () => controller.abort();
    }, [attempt]),
  );

  const open = (cards ?? []).filter((card) => !isOver(card));
  // The API lists the activities with a card in use first.
  const activities = [...new Set(open.map((card) => card.activite))];

  let body: ReactNode;
  if (cards === undefined) {
    body =
      loadError === undefined ? (
        <ActivityIndicator color={colors.primary} style={styles.loading} />
      ) : (
        <EmptyState picture="offline" title="Cartes indisponibles" text={loadError}>
          <Button label="Réessayer" variant="secondary" onPress={() => setAttempt((count) => count + 1)} />
        </EmptyState>
      );
  } else if (activities.length === 0) {
    body = (
      <EmptyState picture="wallet" title="Aucune carte active" text="Une formule vous donne des séances à réserver dans le planning.">
        <Button label="Voir les tarifs" onPress={() => router.navigate('/')} />
      </EmptyState>
    );
  } else {
    body = activities.map((activite) => {
      const mine = open.filter((card) => card.activite === activite);
      const current = mine.filter((card) => card.statut === 'actif').sort(byEnd)[0];
      const waiting = mine
        .filter((card) => card !== current)
        .sort((a, b) => WAITING_ORDER[a.statut] - WAITING_ORDER[b.statut] || byEnd(a, b));
      return (
        <View key={activite} style={styles.activity}>
          <PassCard activite={activite} card={current} paying={waiting.every((card) => card.statut === 'en_attente_paiement')} />
          {waiting.length > 0 && (
            <View style={styles.group}>
              {waiting.map((card, position) => (
                <View key={card.id} style={[styles.row, position < waiting.length - 1 && styles.separator]}>
                  <View style={styles.rowText}>
                    <Text style={styles.value}>{card.formule}</Text>
                    <Text style={styles.detail}>
                      {card.statut === 'en_attente_paiement'
                        ? 'Active dès que votre paiement est confirmé'
                        : position > 0
                          ? 'Démarre après la carte précédente'
                          : current !== undefined
                            ? 'Démarre quand la carte active est terminée'
                            : 'Démarre à votre première réservation'}
                    </Text>
                  </View>
                  <Text style={styles.badge}>{card.statut === 'en_attente_paiement' ? 'Paiement en cours' : 'Prochaine carte'}</Text>
                </View>
              ))}
            </View>
          )}
        </View>
      );
    });
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.page}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            setAttempt((count) => count + 1);
          }}
          tintColor={colors.primary}
        />
      }
    >
      <Stack.Screen options={{ headerStyle: { backgroundColor: colors.surfaceAlt } }} />
      {loadError !== undefined && cards !== undefined && (
        <Text role="alert" style={styles.error}>
          {loadError}
        </Text>
      )}
      {body}

      {cards !== undefined && (
        <View style={styles.section}>
          <Text role="heading" style={styles.sectionTitle}>
            Aide
          </Text>
          <View style={styles.group}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/declarer-maladie')}
              style={(state) => [styles.row, isActive(state) && styles.rowActive]}
            >
              <View style={styles.rowText}>
                <Text style={styles.value}>Déclarer une maladie</Text>
                <Text style={styles.detail}>Faites prolonger votre carte avec un certificat</Text>
              </View>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          </View>
        </View>
      )}

      {history !== undefined && history.length > 0 && (
        <View style={styles.section}>
          <Text role="heading" style={styles.sectionTitle}>
            Mes achats
          </Text>
          <View style={styles.group}>
            {history.map((card, position) => (
              <View key={card.id} style={[styles.row, position < history.length - 1 && styles.separator]}>
                <View style={styles.rowText}>
                  <Text style={styles.value}>
                    {card.activite} · {card.formule}
                  </Text>
                  <Text style={styles.detail}>
                    {formatShortDate(dayOf(card.acheteLe))} · {stateLabel(card)}
                  </Text>
                </View>
                <Text style={styles.amount}>{formatPrice(card.montant)}</Text>
              </View>
            ))}
          </View>
        </View>
      )}
    </ScrollView>
  );
}

// The card in use for one activity, in the centre's colours; or, before it, the activity's first card: not
// started yet, or not paid yet (`paying`).
function PassCard({ activite, card, paying }: { activite: string; card: Card | undefined; paying: boolean }) {
  if (card === undefined) {
    return (
      <View style={styles.card}>
        <Text style={styles.cardActivity}>{activite}</Text>
        <Text style={styles.cardText}>
          {paying
            ? "Paiement en cours de confirmation : votre carte apparaît ici dès qu'il est validé."
            : 'Pas encore commencée : elle démarre à votre première réservation.'}
        </Text>
      </View>
    );
  }
  const unlimited = card.nbSeances === null || card.seancesRestantes === null;
  return (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <Text style={styles.cardActivity}>{card.activite}</Text>
        <Text style={styles.cardTag}>Active</Text>
      </View>
      <Text style={styles.cardText}>{card.formule}</Text>
      {unlimited ? (
        <Text style={styles.cardCount}>Séances illimitées</Text>
      ) : (
        <>
          <Text style={styles.cardCount} accessibilityLabel={`${card.seancesRestantes} séances restantes sur ${card.nbSeances}`}>
            {card.seancesRestantes}
            <Text style={styles.cardCountLabel}>
              {' '}
              {card.seancesRestantes === 1 ? 'séance restante' : 'séances restantes'} sur {card.nbSeances}
            </Text>
          </Text>
          <View style={styles.progress} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <View style={[styles.progressFill, { width: `${(card.seancesRestantes! / card.nbSeances!) * 100}%` }]} />
          </View>
        </>
      )}
      <Text style={styles.cardText}>
        {card.dateFin === null ? 'Démarre à votre première réservation' : `Valable jusqu'au ${toLongDate(card.dateFin)}`}
      </Text>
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
  error: {
    paddingHorizontal: space.xs,
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.error,
  },
  loading: {
    paddingVertical: space.xxl,
  },
  activity: {
    gap: space.s,
  },
  card: {
    gap: space.s,
    padding: space.xl,
    borderRadius: radius.l,
    backgroundColor: colors.primary,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.m,
  },
  cardActivity: {
    flexShrink: 1,
    fontFamily: fonts.extrabold,
    fontSize: 24,
    color: colors.surface,
  },
  cardTag: {
    paddingHorizontal: space.s,
    paddingVertical: 2,
    borderRadius: radius.s,
    overflow: 'hidden',
    backgroundColor: colors.accent,
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.primary,
  },
  cardText: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 22,
    color: colors.surface,
  },
  cardCount: {
    marginTop: space.s,
    fontFamily: fonts.extrabold,
    fontSize: 44,
    lineHeight: 52,
    color: colors.accent,
  },
  cardCountLabel: {
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.surface,
  },
  progress: {
    height: 8,
    marginBottom: space.s,
    borderRadius: radius.s,
    overflow: 'hidden',
    backgroundColor: colors.primaryDark,
  },
  progressFill: {
    height: '100%',
    borderRadius: radius.s,
    backgroundColor: colors.accent,
  },
  section: {
    gap: space.s,
  },
  sectionTitle: {
    paddingHorizontal: space.xs,
    fontFamily: fonts.bold,
    fontSize: 13,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  group: {
    borderRadius: radius.l,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  row: {
    minHeight: 60,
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
  rowActive: {
    backgroundColor: colors.surfaceAlt,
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
  badge: {
    paddingHorizontal: space.s,
    paddingVertical: 2,
    borderRadius: radius.s,
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt,
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.muted,
  },
  amount: {
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.text,
  },
  chevron: {
    fontFamily: fonts.semibold,
    fontSize: 22,
    color: colors.muted,
  },
});
