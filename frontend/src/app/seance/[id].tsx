import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ReactNode, useCallback, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { agendaUrl, api, ApiError } from '../../api/client';
import { isSecretariat, isStaffOnly, useAuth } from '../../auth/AuthProvider';
import { AppHeader } from '../../components/AppHeader';
import { Button } from '../../components/Button';
import { CancelSeance } from '../../components/CancelSeance';
import { CoverImage } from '../../components/CoverImage';
import { LinkButton } from '../../components/LinkButton';
import { Paragraph } from '../../components/Paragraph';
import { SuccessMark } from '../../components/SuccessMark';
import { missingLabel, placesLabel, SeanceStatus } from '../../components/SeanceStatus';
import { Tag } from '../../components/Tag';
import { Title } from '../../components/Title';
import { colors, fonts, sizes, space } from '../../theme';
import { Day, dayOf, formatDeadline, formatLongDay, formatTime, toLongDate } from '../../utils/dates';

const WIDE = 900;
const MAX_WIDTH = 1200;
const PHOTO = require('../../../assets/images/bassin.jpg');
const PHOTO_RATIO = 1000 / 1250;

type Credit = {
  abonnementId: number;
  formule: string;
  seancesRestantes: number | null;
  dateFin: Day;
  demarree: boolean;
};

type Seance = {
  id: number;
  activite: string;
  debut: string;
  fin: string;
  capacite: number;
  placesLibres: number;
  annulee: boolean;
  limiteAnnulation: string;
  reservee: boolean;
  credit: Credit | null;
  positionAttente: number | null;
  manquants: number | null;
};

type Booking = {
  id: number;
  limiteAnnulation: string;
  credit: Credit;
};

// C3 (UC06): the session, the pass it will use and the cancellation deadline, then the booking.
export default function SeanceScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { width } = useWindowDimensions();
  const { roles } = useAuth();
  const wide = width >= WIDE;
  const [seance, setSeance] = useState<Seance>();
  const [loadError, setLoadError] = useState<string>();
  const [error, setError] = useState<string>();
  const [booking, setBooking] = useState<Booking>();
  const [sending, setSending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/planning'));

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<Seance>(`/seances/${id}`, { signal: controller.signal }).then(
        (data) => {
          setSeance(data);
          setLoadError(undefined);
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setLoadError(failure.message);
        },
      );
      return () => controller.abort();
    }, [id, attempt]),
  );

  const book = async () => {
    if (seance === undefined) return;
    setSending(true);
    setError(undefined);
    try {
      setBooking(await api<Booking>('/reservations', { method: 'POST', body: { seanceId: seance.id } }));
    } catch (failure) {
      const apiError = failure as ApiError;
      setError(apiError.message);
      // The session or the pass changed since the screen was loaded: show what is true now.
      if (apiError.code === 'session_full' || apiError.code === 'already_booked' || apiError.code === 'no_credit') {
        setAttempt((count) => count + 1);
      }
    } finally {
      setSending(false);
    }
  };

  const changeWaitingList = async (method: 'POST' | 'DELETE') => {
    if (seance === undefined) return;
    setSending(true);
    setError(undefined);
    try {
      await api(`/seances/${seance.id}/liste-attente`, { method });
    } catch (failure) {
      setError((failure as ApiError).message);
    } finally {
      setSending(false);
      // The position, or the places left, changed in any case.
      setAttempt((count) => count + 1);
    }
  };

  let body: ReactNode;
  let action: ReactNode;
  if (seance === undefined) {
    body =
      loadError === undefined ? (
        <Paragraph>Chargement de la séance…</Paragraph>
      ) : (
        <View style={styles.heading}>
          <Title>Séance introuvable</Title>
          <Text role="alert" style={styles.error}>
            {loadError}
          </Text>
          <LinkButton label="Réessayer" onPress={() => setAttempt((count) => count + 1)} />
        </View>
      );
  } else if (booking !== undefined) {
    body = <Booked seance={seance} booking={booking} onReservations={() => router.replace('/mes-reservations')} onPlanning={back} />;
  } else {
    const started = new Date(seance.debut) <= new Date();
    const full = seance.placesLibres <= 0;
    const minutes = Math.round((new Date(seance.fin).getTime() - new Date(seance.debut).getTime()) / 60000);

    const staffView = isStaffOnly(roles);
    let summary: ReactNode;
    if (staffView) {
      summary = (
        <Paragraph>
          {seance.annulee
            ? 'Cette séance est annulée.'
            : "Les réservations d'un client se font depuis sa fiche. Les présences se prennent dans l'écran Aujourd'hui."}
        </Paragraph>
      );
      if (!seance.annulee) {
        action = (
          <Button
            label="Voir les inscrits et les présences"
            onPress={() => router.push({ pathname: '/accueil/aujourdhui', params: { jour: dayOf(seance.debut), seance: String(seance.id) } })}
          />
        );
      }
    } else if (seance.annulee) {
      summary = <Paragraph>Cette séance est annulée. Choisissez une autre séance dans le planning.</Paragraph>;
    } else if (started) {
      summary = <Paragraph>Cette séance a déjà commencé.</Paragraph>;
    } else if (seance.reservee) {
      summary = (
        <>
          <Paragraph>Vous avez une place pour cette séance.</Paragraph>
          <LinkButton label="Voir mes réservations" onPress={() => router.push('/mes-reservations')} />
        </>
      );
    } else if (full && seance.positionAttente !== null) {
      summary = (
        <>
          <Paragraph>
            Vous êtes {seance.positionAttente === 1 ? '1re personne' : `${seance.positionAttente}e personne`} sur la liste d'attente. Si une
            place se libère, nous vous écrirons.
          </Paragraph>
          <LinkButton label="Me retirer de la liste" onPress={() => !sending && changeWaitingList('DELETE')} />
        </>
      );
    } else if (full && seance.credit !== null) {
      summary = (
        <Paragraph>
          Cette séance est complète. Inscrivez-vous sur la liste d'attente : si une place se libère, nous vous écrirons et elle vous
          sera gardée jusqu'à 2 heures.
        </Paragraph>
      );
      action = <Button label="M'inscrire sur la liste d'attente" loading={sending} onPress={() => changeWaitingList('POST')} />;
    } else if (full) {
      summary = <Paragraph>Cette séance est complète. Choisissez une autre séance dans le planning.</Paragraph>;
    } else if (seance.credit === null) {
      summary = (
        <Paragraph>
          Vous n'avez pas de séance disponible en {seance.activite.toLowerCase()} à cette date. Achetez une formule pour réserver.
        </Paragraph>
      );
      action = <Button label="Voir les formules" onPress={() => router.push('/')} />;
    } else {
      const left = seance.credit.seancesRestantes;
      const deadlineOpen = new Date(seance.limiteAnnulation) > new Date();
      summary = (
        <View style={styles.rows}>
          <Row
            label="Séance débitée"
            value={`${seance.activite} · ${seance.credit.formule}`}
            note={left === null ? 'Séances illimitées' : `Il vous en restera ${left - 1}`}
          />
          <Row
            label="Carte valable jusqu'au"
            value={toLongDate(seance.credit.dateFin)}
            note={seance.credit.demarree ? undefined : 'Votre carte démarre avec cette réservation'}
          />
          <Row
            label="Annulation gratuite"
            value={deadlineOpen ? `Jusqu'au ${formatDeadline(seance.limiteAnnulation)}` : 'Délai dépassé'}
            note={deadlineOpen ? "Après, contactez l'accueil" : 'La séance reste débitée'}
          />
        </View>
      );
      action = <Button label="Confirmer la réservation" loading={sending} onPress={book} />;
    }

    body = (
      <View style={[styles.columns, wide && styles.columnsWide]}>
        <View style={[styles.main, wide && styles.mainWide]}>
          <View style={styles.tags}>
            <SeanceStatus seance={seance} />
            {seance.manquants !== null && <Tag label={missingLabel(seance.manquants)} tone="soft" />}
          </View>
          <View style={styles.heading}>
            <Text style={styles.day}>{formatLongDay(dayOf(seance.debut))}</Text>
            <Title>{seance.activite}</Title>
            <Text style={styles.start}>
              {formatTime(seance.debut)}{' '}
              <Text style={styles.end}>
                à {formatTime(seance.fin)} · {minutes} min
              </Text>
            </Text>
            {!seance.annulee && !started && <Text style={styles.places}>{placesLabel(seance.placesLibres, seance.capacite)}</Text>}
          </View>
          {wide && (
            <View style={styles.photo}>
              <CoverImage source={PHOTO} aspectRatio={PHOTO_RATIO} focusY={0.75} />
            </View>
          )}
        </View>

        <View style={[styles.aside, wide && styles.asideWide]}>
          <Text role="heading" style={styles.asideTitle}>
            {staffView ? 'Gestion de la séance' : 'Votre réservation'}
          </Text>
          {summary}
          {error !== undefined && (
            <Text role="alert" style={styles.error}>
              {error}
            </Text>
          )}
          {wide && action}
          {wide && action !== undefined && (
            <View style={styles.center}>
              <LinkButton label="Revenir au planning" onPress={back} />
            </View>
          )}
          {isSecretariat(roles) && !seance.annulee && !started && (
            <CancelSeance
              seanceId={seance.id}
              inscrits={seance.capacite - seance.placesLibres}
              onCancelled={() => setAttempt((count) => count + 1)}
            />
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <AppHeader />
      <ScrollView automaticallyAdjustKeyboardInsets style={styles.scroll} contentContainerStyle={[styles.page, styles.content]}>
        {booking === undefined && <LinkButton label="Retour au planning" onPress={back} />}
        {body}
      </ScrollView>
      {!wide && booking === undefined && action !== undefined && <View style={styles.bottomBar}>{action}</View>}
    </View>
  );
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

function Booked({
  seance,
  booking,
  onReservations,
  onPlanning,
}: {
  seance: Seance;
  booking: Booking;
  onReservations: () => void;
  onPlanning: () => void;
}) {
  const left = booking.credit.seancesRestantes;
  const deadlineOpen = new Date(booking.limiteAnnulation) > new Date();

  return (
    <View style={styles.booked} accessibilityLiveRegion="polite">
      <SuccessMark />
      <View style={styles.heading}>
        <Title>Place réservée</Title>
        <Text style={styles.bookedWhat}>
          {seance.activite}, {formatLongDay(dayOf(seance.debut)).toLowerCase()} à {formatTime(seance.debut)}
        </Text>
      </View>
      <View style={styles.rows}>
        <Row label="Il vous reste" value={left === null ? 'Séances illimitées' : `${left} ${left === 1 ? 'séance' : 'séances'}`} />
        <Row
          label="Annulation gratuite"
          value={deadlineOpen ? `Jusqu'au ${formatDeadline(booking.limiteAnnulation)}` : 'Délai dépassé'}
          note={deadlineOpen ? 'Depuis « Mes réservations »' : 'La séance reste débitée'}
        />
      </View>
      <LinkButton label="Ajouter à mon agenda" onPress={() => Linking.openURL(agendaUrl(seance.id))} />
      <Button label="Voir mes réservations" onPress={onReservations} />
      <View style={styles.center}>
        <LinkButton label="Retour au planning" onPress={onPlanning} />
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
    gap: space.xl,
    paddingTop: space.xxl,
    paddingBottom: space.huge,
  },
  heading: {
    gap: space.s,
  },
  columns: {
    gap: space.xxl,
  },
  columnsWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.xxxl,
  },
  main: {
    gap: space.l,
  },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.s,
  },
  mainWide: {
    flex: 1,
  },
  day: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  start: {
    fontFamily: fonts.extrabold,
    fontSize: 26,
    color: colors.text,
  },
  end: {
    fontFamily: fonts.regular,
    fontSize: 17,
    color: colors.muted,
  },
  places: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.muted,
  },
  photo: {
    height: 260,
    marginTop: space.s,
    overflow: 'hidden',
    backgroundColor: colors.primarySoft,
  },
  aside: {
    gap: space.m,
  },
  asideWide: {
    width: 440,
    padding: space.xxl,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  asideTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 17,
    textTransform: 'uppercase',
    color: colors.primary,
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
    fontSize: 13,
    textAlign: 'right',
    color: colors.muted,
  },
  center: {
    alignItems: 'center',
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
  bottomBar: {
    padding: space.l,
    paddingHorizontal: space.xl,
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  booked: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    gap: space.xl,
    paddingTop: space.xl,
  },
  bookedWhat: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    color: colors.text,
  },
});
