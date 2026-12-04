import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { Button } from '../../components/Button';
import { ClientSearch } from '../../components/ClientSearch';
import { LinkButton } from '../../components/LinkButton';
import { Paragraph } from '../../components/Paragraph';
import { StaffLayout } from '../../components/StaffLayout';
import { Tag } from '../../components/Tag';
import { Title } from '../../components/Title';
import { colors, fonts, sizes, space } from '../../theme';
import { dayOf, formatLongDay, formatTime, toLongDate, today } from '../../utils/dates';

const WIDE = 1100;

type Payment = { montant: number; moyen: 'en_ligne' | 'virement' | 'qr_code' | 'especes'; payeLe: string | null };

type Card = {
  id: number;
  activite: string;
  formule: string;
  statut: 'actif' | 'en_file' | 'en_attente_paiement' | 'expire';
  nbSeances: number | null;
  seancesRestantes: number | null;
  dateDebut: string | null;
  dateFin: string | null;
  paiement: Payment | null;
};

type Booking = { id: number; seanceId: number; activite: string; debut: string; seanceAnnulee: boolean };

type ClientDetail = {
  id: string;
  nom: string;
  prenom: string;
  email: string | null;
  telephone: string | null;
  dateNaissance: string;
  adresse: string;
  dateInscription: string;
  abonnements: Card[];
  reservations: Booking[];
};

const paymentMethods: Record<Payment['moyen'], string> = {
  en_ligne: 'en ligne',
  virement: 'par virement',
  qr_code: 'par QR code',
  especes: 'en espèces',
};

// B3: find a client, then see their details, passes and coming sessions.
export default function Clients() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;

  return (
    <StaffLayout active="clients">
      <View style={[styles.layout, wide && styles.layoutWide]}>
        <View style={[styles.search, wide && styles.searchWide]}>
          <ClientSearch selectedId={id} onSelect={(client) => router.setParams({ id: client.id })} />
          <Button label="Créer une fiche client" variant="secondary" onPress={() => router.push('/accueil/nouveau-client')} />
        </View>
        <View style={styles.file}>
          {id === undefined ? (
            <View style={styles.heading}>
              <Title>Clients</Title>
              <Paragraph>Recherchez un client par son nom ou sa date de naissance pour ouvrir sa fiche.</Paragraph>
            </View>
          ) : (
            <ClientFile key={id} id={id} />
          )}
        </View>
      </View>
    </StaffLayout>
  );
}

function ClientFile({ id }: { id: string }) {
  const router = useRouter();
  const [client, setClient] = useState<ClientDetail>();
  const [loadError, setLoadError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [cancelling, setCancelling] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string>();

  // Reloaded on focus: coming back from a sale shows the new pass.
  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<ClientDetail>(`/clients/${id}`, { signal: controller.signal }).then(
        (data) => {
          setClient(data);
          setLoadError(undefined);
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setLoadError(failure.message);
        },
      );
      return () => controller.abort();
    }, [id, attempt]),
  );

  if (client === undefined) {
    return loadError === undefined ? (
      <Paragraph>Chargement de la fiche…</Paragraph>
    ) : (
      <View style={styles.section}>
        <Text role="alert" style={styles.error}>
          {loadError}
        </Text>
        <LinkButton label="Réessayer" onPress={() => setAttempt((count) => count + 1)} />
      </View>
    );
  }

  async function cancel(booking: Booking) {
    setBusy(true);
    setCancelError(undefined);
    try {
      await api(`/clients/${id}/reservations/${booking.id}`, { method: 'DELETE' });
      setCancelling(null);
      setAttempt((count) => count + 1);
    } catch (e) {
      setCancelError(e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  const details = [
    { label: 'Date de naissance', value: toLongDate(client.dateNaissance) },
    { label: 'Téléphone', value: client.telephone ?? 'Non renseigné' },
    { label: 'Adresse', value: client.adresse },
    { label: 'Email', value: client.email ?? 'Aucun' },
    { label: 'Client depuis le', value: toLongDate(client.dateInscription) },
  ];

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <View style={styles.heading}>
          <Text style={styles.overline}>Fiche client</Text>
          <Title>{`${client.prenom} ${client.nom}`}</Title>
        </View>
        <View style={styles.headerButtons}>
          <View style={styles.headerButton}>
            <Button label="Vendre une formule" onPress={() => router.push({ pathname: '/accueil/vente', params: { client: client.id } })} />
          </View>
          <View style={styles.headerButton}>
            <Button
              label="Réserver une séance"
              variant="secondary"
              onPress={() => router.push({ pathname: '/accueil/reservation', params: { client: client.id } })}
            />
          </View>
        </View>
      </View>

      {client.email === null && (
        <View style={styles.notice}>
          <Tag label="Sans compte" tone="soft" />
          <Text style={styles.noticeText}>Pas d'adresse email : l'accueil réserve et annule pour ce client.</Text>
        </View>
      )}

      <View style={styles.details}>
        {details.map((detail) => (
          <View key={detail.label} style={styles.detail}>
            <Text style={styles.detailLabel}>{detail.label}</Text>
            <Text style={styles.detailValue}>{detail.value}</Text>
          </View>
        ))}
      </View>

      <Text role="heading" style={styles.subtitle}>
        Abonnements
      </Text>
      {client.abonnements.length === 0 ? (
        <Paragraph>Aucun abonnement en cours.</Paragraph>
      ) : (
        <View style={styles.cards}>
          {client.abonnements.map((card) => (
            <CardSummary key={card.id} card={card} />
          ))}
        </View>
      )}

      <Text role="heading" style={styles.subtitle}>
        Prochaines séances
      </Text>
      {cancelError !== undefined && (
        <Text role="alert" style={styles.error}>
          {cancelError}
        </Text>
      )}
      {client.reservations.length === 0 ? (
        <Paragraph>Aucune séance réservée.</Paragraph>
      ) : (
        <View style={styles.bookings}>
          {client.reservations.map((booking) => (
            <View key={booking.id} style={styles.booking}>
              <Text style={styles.bookingText}>
                {formatLongDay(dayOf(booking.debut))} · {formatTime(booking.debut)} · {booking.activite}
              </Text>
              {booking.seanceAnnulee || new Date(booking.debut) <= new Date() ? (
                <Tag label={booking.seanceAnnulee ? 'Annulée par le centre' : 'En cours'} tone="neutral" />
              ) : cancelling === booking.id ? (
                <View style={styles.bookingActions}>
                  <View style={styles.bookingButton}>
                    <Button label="Confirmer l'annulation" variant="secondary" onPress={() => cancel(booking)} loading={busy} />
                  </View>
                  <LinkButton label="Garder" onPress={() => setCancelling(null)} />
                </View>
              ) : (
                <LinkButton label="Annuler" onPress={() => setCancelling(booking.id)} />
              )}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function CardSummary({ card }: { card: Card }) {
  // A used-up pass stays `actif`: a cancelled booking gives it a session back.
  // An ended pass becomes `expire` within the hour.
  const ended = card.statut === 'expire' || (card.dateFin !== null && card.dateFin < today());
  const usedUp = card.seancesRestantes === 0;
  const status =
    card.statut === 'actif' || card.statut === 'expire'
      ? ended
        ? 'Terminée'
        : usedUp
          ? 'Épuisée'
          : 'Active'
      : card.statut === 'en_file'
        ? 'En attente'
        : 'À payer';
  const remaining =
    card.seancesRestantes === null
      ? 'Séances illimitées'
      : `${card.seancesRestantes} ${card.seancesRestantes === 1 ? 'séance restante' : 'séances restantes'}`;

  return (
    <View style={styles.card}>
      <Tag label={status} tone={status === 'Active' ? 'accent' : 'neutral'} />
      <Text style={styles.cardTitle}>
        {card.activite} · {card.formule}
      </Text>
      <Text style={styles.small}>
        {remaining}
        {card.dateFin !== null
          ? ` · jusqu'au ${toLongDate(card.dateFin)}`
          : card.statut === 'actif' && ' · démarre à la première réservation'}
      </Text>
      {card.paiement !== null && (
        <Text style={styles.small}>
          Payée {card.paiement.montant} € {paymentMethods[card.paiement.moyen]}
          {card.paiement.payeLe !== null && ` le ${toLongDate(dayOf(card.paiement.payeLe))}`}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  layout: {
    gap: space.xxl,
  },
  layoutWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  search: {
    gap: space.m,
  },
  searchWide: {
    width: 340,
  },
  file: {
    flex: 1,
    minWidth: 0,
  },
  section: {
    gap: space.xl,
  },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: space.m,
  },
  heading: {
    flexShrink: 1,
    gap: space.s,
  },
  overline: {
    fontFamily: fonts.bold,
    fontSize: 13,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  headerButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.m,
  },
  headerButton: {
    width: 260,
    maxWidth: '100%',
  },
  notice: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.s,
    padding: space.l,
    backgroundColor: colors.surfaceAlt,
  },
  noticeText: {
    flexShrink: 1,
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.text,
  },
  details: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xl,
    padding: space.xl,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  detail: {
    flexBasis: 180,
    flexGrow: 1,
    gap: space.xs,
  },
  detailLabel: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.muted,
  },
  detailValue: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.text,
  },
  subtitle: {
    fontFamily: fonts.extrabold,
    fontSize: 17,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  cards: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.m,
  },
  card: {
    flexBasis: 260,
    flexGrow: 1,
    gap: space.xs,
    padding: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  cardTitle: {
    marginTop: space.xs,
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.text,
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  bookings: {
    borderWidth: sizes.border,
    borderColor: colors.border,
    borderBottomWidth: 0,
  },
  booking: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.s,
    minHeight: sizes.touch,
    paddingVertical: space.m,
    paddingHorizontal: space.l,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  bookingActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.l,
  },
  bookingButton: {
    width: 240,
  },
  bookingText: {
    flexShrink: 1,
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.text,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.error,
  },
});
