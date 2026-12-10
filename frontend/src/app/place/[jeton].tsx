import { useLocalSearchParams, useRouter } from 'expo-router';
import { ReactNode, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { useAuth } from '../../auth/AuthProvider';
import { AppHeader } from '../../components/AppHeader';
import { Button } from '../../components/Button';
import { CartButtonSpacer } from '../../components/CartButton';
import { LinkButton } from '../../components/LinkButton';
import { Paragraph } from '../../components/Paragraph';
import { SeanceDialog } from '../../components/SeanceDialog';
import { Tag } from '../../components/Tag';
import { Title } from '../../components/Title';
import { colors, fonts, sizes, space, textSize } from '../../theme';
import { Day, dayOf, formatDeadline, formatLongDay, formatTime, toLongDate } from '../../utils/dates';

const MAX_WIDTH = 720;

type Credit = {
  formule: string;
  seancesRestantes: number | null;
  dateFin: Day;
  demarree: boolean;
};

type Offre = {
  statut: 'ouverte' | 'confirmee' | 'refusee' | 'expiree' | 'en_attente' | 'annulee';
  activite: string;
  debut: string;
  fin: string;
  limiteAnnulation: string;
  expireLe: string;
  credit: Credit | null;
};

type Booking = {
  limiteAnnulation: string;
  credit: Credit;
};

const closed: Record<Exclude<Offre['statut'], 'ouverte'>, string> = {
  confirmee: 'Vous avez déjà confirmé cette place. Elle se trouve dans vos réservations.',
  refusee: 'Vous avez refusé cette place. Elle a été proposée à la personne suivante.',
  expiree: 'Le délai pour répondre est dépassé. La place a été proposée à la personne suivante.',
  en_attente:
    "Cette place n'est plus disponible : un équipement est hors service. Vous gardez votre rang dans la liste d'attente et recevrez un mail si une place se libère.",
  annulee: 'Cette séance a été annulée par le centre.',
};

// Opened from the waiting list email. Only the client it was sent to can answer: a forwarded email gives no one else the place.
export default function PlaceOffer() {
  const router = useRouter();
  const { jeton } = useLocalSearchParams<{ jeton: string }>();
  const { status } = useAuth();
  const [offre, setOffre] = useState<Offre>();
  const [loadError, setLoadError] = useState<ApiError>();
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState<'confirmer' | 'refuser'>();
  const [booking, setBooking] = useState<Booking>();
  const [refused, setRefused] = useState(false);
  const [confirmingRefusal, setConfirmingRefusal] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const path = `/liste-attente/offres/${encodeURIComponent(jeton)}`;
  const signedIn = status === 'signedIn';

  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    api<Offre>(path, { signal: controller.signal }).then(
      (data) => {
        setOffre(data);
        setLoadError(undefined);
      },
      (failure: ApiError) => {
        if (!controller.signal.aborted) setLoadError(failure);
      },
    );
    return () => controller.abort();
  }, [path, attempt, signedIn]);

  const answer = async (choice: 'confirmer' | 'refuser') => {
    setSending(choice);
    setError(undefined);
    try {
      const result = await api<Booking | undefined>(`${path}/${choice}`, { method: 'POST' });
      if (choice === 'confirmer') setBooking(result);
      else setRefused(true);
      setConfirmingRefusal(false);
    } catch (failure) {
      const apiError = failure as ApiError;
      setError(apiError.message);
      // The offer changed since the page was loaded: show what is true now.
      if (apiError.code === 'offer_closed' || apiError.code === 'session_closed' || apiError.code === 'no_credit') {
        setConfirmingRefusal(false);
        setAttempt((count) => count + 1);
      }
    } finally {
      setSending(undefined);
    }
  };

  // A refused place goes to the next person at once: one stray tap must not give it away.
  const askRefusal = (when: string) => {
    if (sending !== undefined) return;
    setError(undefined);
    if (Platform.OS === 'web') {
      setConfirmingRefusal(true);
      return;
    }
    Alert.alert('Refuser cette place ?', `${when}.`, [
      { text: 'Garder la place', style: 'cancel' },
      { text: 'Refuser la place', style: 'destructive', onPress: () => answer('refuser') },
    ]);
  };

  const toReservations = () => router.replace('/mes-reservations');
  const toPlanning = <LinkButton label="Voir le planning" onPress={() => router.replace('/planning')} />;

  let body: ReactNode;
  if (!signedIn) {
    // Once signed in, the client comes back here.
    body = (
      <>
        <Title>Une place se libère</Title>
        <Paragraph>Connectez-vous avec l'adresse email qui a reçu ce message pour confirmer ou refuser la place.</Paragraph>
        <Button label="Se connecter" onPress={() => router.push({ pathname: '/login', params: { retour: `/place/${jeton}` } })} />
      </>
    );
  } else if (offre === undefined) {
    body =
      loadError === undefined ? (
        <View style={styles.waiting}>
          <ActivityIndicator color={colors.primary} />
          <Paragraph>Chargement de votre place…</Paragraph>
        </View>
      ) : (
        <>
          <Title>Place introuvable</Title>
          <Text role="alert" style={styles.error}>
            {loadError.code === 'not_found'
              ? "Ce lien ne correspond à aucune place de votre compte. Vérifiez que vous êtes connecté avec l'adresse email qui a reçu le message."
              : loadError.code === 'forbidden'
                ? 'Ce lien est réservé aux clients. Connectez-vous avec le compte qui a reçu le message.'
                : loadError.message}
          </Text>
          {loadError.code === 'not_found' || loadError.code === 'forbidden' ? (
            toPlanning
          ) : (
            <LinkButton label="Réessayer" onPress={() => setAttempt((count) => count + 1)} />
          )}
        </>
      );
  } else {
    const when = `${offre.activite}, ${formatLongDay(dayOf(offre.debut)).toLowerCase()} à ${formatTime(offre.debut)}`;
    if (booking !== undefined) {
      const left = booking.credit.seancesRestantes;
      body = (
        <>
          <Tag label="Place confirmée" tone="success" />
          <Title>Place réservée</Title>
          <Text style={styles.what}>{when}</Text>
          <View style={styles.rows}>
            <Row label="Il vous reste" value={left === null ? 'Séances illimitées' : `${left} ${left === 1 ? 'séance' : 'séances'}`} />
            <Row label="Annulation gratuite" value={deadline(booking.limiteAnnulation)} />
          </View>
          <Button label="Voir mes réservations" onPress={toReservations} />
        </>
      );
    } else if (refused) {
      body = (
        <>
          <Title>Merci de nous avoir prévenus</Title>
          <Paragraph>La place est proposée à la personne suivante sur la liste d'attente.</Paragraph>
          {toPlanning}
        </>
      );
    } else if (offre.statut !== 'ouverte') {
      body = (
        <>
          <Title>{offre.statut === 'confirmee' ? 'Place réservée' : "Cette place n'est plus disponible"}</Title>
          <Text style={styles.what}>{when}</Text>
          <Paragraph>{closed[offre.statut]}</Paragraph>
          {offre.statut === 'confirmee' ? (
            <Button label="Voir mes réservations" onPress={toReservations} />
          ) : (
            toPlanning
          )}
        </>
      );
    } else {
      const credit = offre.credit;
      body = (
        <>
          <Tag label={`Réservée pour vous jusqu'au ${formatDeadline(offre.expireLe)}`} />
          <Title>Une place se libère</Title>
          <Text style={styles.what}>{when}</Text>
          {credit === null ? (
            <Paragraph>
              Vous n'avez plus de séance disponible en {offre.activite.toLowerCase()} à cette date. Achetez une formule avant le{' '}
              {formatDeadline(offre.expireLe)}, puis revenez sur cette page pour confirmer votre place.
            </Paragraph>
          ) : (
            <View style={styles.rows}>
              <Row
                label="Séance débitée"
                value={credit.formule}
                note={credit.seancesRestantes === null ? 'Séances illimitées' : `Il vous en restera ${credit.seancesRestantes - 1}`}
              />
              <Row
                label="Carte valable jusqu'au"
                value={toLongDate(credit.dateFin)}
                note={credit.demarree ? undefined : 'Votre carte démarre avec cette réservation'}
              />
              <Row label="Annulation gratuite" value={deadline(offre.limiteAnnulation)} />
            </View>
          )}
          {error !== undefined && !confirmingRefusal && (
            <Text role="alert" style={styles.error}>
              {error}
            </Text>
          )}
          {credit === null ? (
            <Button label="Voir les formules" onPress={() => router.push('/')} />
          ) : (
            <Button label="Confirmer ma place" loading={sending === 'confirmer'} disabled={sending !== undefined} onPress={() => answer('confirmer')} />
          )}
          <LinkButton label="Je ne peux pas venir" onPress={() => askRefusal(when)} />
        </>
      );
    }
  }

  return (
    <View style={styles.root}>
      <AppHeader />
      <ScrollView style={styles.scroll} contentContainerStyle={[styles.page, styles.content]} contentInsetAdjustmentBehavior="automatic">
        <View style={styles.column} accessibilityLiveRegion="polite">
          {body}
        </View>
        <CartButtonSpacer />
      </ScrollView>

      {confirmingRefusal && offre !== undefined && (
        <SeanceDialog
          tone="danger"
          tag="Liste d'attente"
          title="Refuser cette place ?"
          confirmLabel="Oui, refuser"
          activite={offre.activite}
          debut={offre.debut}
          fin={offre.fin}
          note="La place est proposée à la personne suivante sur la liste."
          keepLabel="Garder la place"
          busy={sending === 'refuser'}
          error={error}
          onConfirm={() => answer('refuser')}
          onClose={() => {
            setConfirmingRefusal(false);
            setError(undefined);
          }}
        />
      )}
    </View>
  );
}

function deadline(limite: string): string {
  return new Date(limite) > new Date() ? `Jusqu'au ${formatDeadline(limite)}` : 'Délai dépassé';
}

function Row({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.rowValue}>
        <Text style={styles.value}>{value}</Text>
        {note !== undefined && <Text style={styles.note}>{note}</Text>}
      </View>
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
  what: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    color: colors.text,
  },
  rows: {
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: space.m,
    paddingVertical: space.l,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  rowLabel: {
    flexShrink: 1,
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.muted,
  },
  rowValue: {
    flexShrink: 1,
    alignItems: 'flex-end',
  },
  value: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    textAlign: 'right',
    color: colors.text,
  },
  note: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    textAlign: 'right',
    color: colors.muted,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
});
