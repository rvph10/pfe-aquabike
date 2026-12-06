import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, ApiError } from '../../api/client';
import { isStaffOnly, useAuth } from '../../auth/AuthProvider';
import { AppHeader } from '../../components/AppHeader';
import { Button } from '../../components/Button';
import { CoverImage } from '../../components/CoverImage';
import { LinkButton } from '../../components/LinkButton';
import { Paragraph } from '../../components/Paragraph';
import { TextField } from '../../components/TextField';
import { placesLabel, SeanceStatus } from '../../components/SeanceStatus';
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
};

type Motif = 'prof_malade' | 'chlore' | 'trop_peu_inscrits' | 'autre';

const motifs: { key: Motif; label: string }[] = [
  { key: 'prof_malade', label: 'Professeur malade' },
  { key: 'chlore', label: 'Problème de chlore' },
  { key: 'trop_peu_inscrits', label: "Trop peu d'inscrits" },
  { key: 'autre', label: 'Autre motif' },
];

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
  // In the app the session opens in a sheet over the planning, closed by a swipe down or by « Fermer ».
  const sheet = Platform.OS !== 'web';
  // Only Android sizes the sheet to its content; elsewhere the page fills the sheet.
  const fitted = Platform.OS === 'android';
  const { bottom } = useSafeAreaInsets();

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
          <LinkButton label={sheet ? 'Voir mes séances' : 'Voir mes réservations'} onPress={() => router.push('/mes-reservations')} />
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
          {sheet ? (
            <View style={styles.heading}>
              <Text style={styles.sheetDay}>{formatLongDay(dayOf(seance.debut))}</Text>
              <Title>{seance.activite}</Title>
              <View style={styles.facts}>
                <Fact label="Horaire" value={`${formatTime(seance.debut)} à ${formatTime(seance.fin)}`} />
                <Fact label="Durée" value={`${minutes} min`} />
                <Fact
                  label="Places"
                  value={
                    seance.annulee
                      ? 'Annulée'
                      : started
                        ? 'Terminée'
                        : seance.reservee
                          ? 'Réservée'
                          : full
                            ? 'Complet'
                            : `${seance.placesLibres} sur ${seance.capacite}`
                  }
                />
              </View>
            </View>
          ) : (
            <>
              <SeanceStatus seance={seance} />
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
            </>
          )}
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
          {roles.includes('admin') && !seance.annulee && !started && (
            <CancelSeance seance={seance} onCancelled={() => setAttempt((count) => count + 1)} />
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={fitted ? styles.sheet : styles.root}>
      <AppHeader />
      <ScrollView
        automaticallyAdjustKeyboardInsets
        style={fitted ? styles.sheetScroll : styles.scroll}
        contentContainerStyle={[styles.page, styles.content, sheet && styles.sheetContent]}
      >
        {booking === undefined &&
          (sheet ? (
            <Pressable accessibilityRole="button" onPress={back} hitSlop={space.m} style={styles.close}>
              <Text style={styles.closeLabel}>Fermer</Text>
            </Pressable>
          ) : (
            <LinkButton label="Retour au planning" onPress={back} />
          ))}
        {body}
      </ScrollView>
      {!wide && booking === undefined && action !== undefined && <View style={[styles.bottomBar, { paddingBottom: space.l + bottom }]}>{action}</View>}
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

// Side by side on the website; on a phone the label sits above, so a long value keeps the full width.
function Row({ label, value, note }: { label: string; value: string; note?: string }) {
  const stacked = Platform.OS !== 'web';
  return (
    <View style={[styles.row, stacked && styles.rowStacked]}>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={[styles.rowValue, stacked && styles.rowValueStacked]}>
        <Text style={[styles.value, stacked && styles.left]}>{value}</Text>
        {note !== undefined && <Text style={[styles.note, stacked && styles.left]}>{note}</Text>}
      </View>
    </View>
  );
}

// B5 (UC22): the admin cancels the session with a reason. Booked clients get their session back and an email.
function CancelSeance({ seance, onCancelled }: { seance: Seance; onCancelled: () => void }) {
  const [open, setOpen] = useState(false);
  const [motif, setMotif] = useState<Motif>();
  const [precision, setPrecision] = useState('');
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const inscrits = seance.capacite - seance.placesLibres;

  const cancel = async () => {
    if (motif === undefined) {
      setError('Choisissez un motif.');
      return;
    }
    if (motif === 'autre' && precision.trim() === '') {
      setError('Précisez le motif.');
      return;
    }
    setSending(true);
    setError(undefined);
    try {
      await api(`/seances/${seance.id}/annulation`, { method: 'POST', body: { motif, precision: motif === 'autre' ? precision : null } });
      onCancelled();
    } catch (failure) {
      setError((failure as ApiError).message);
      setSending(false);
    }
  };

  if (!open) {
    return <LinkButton label="Annuler la séance" onPress={() => setOpen(true)} />;
  }

  return (
    <View style={styles.cancel}>
      <Text role="heading" style={styles.asideTitle}>
        Annuler la séance
      </Text>
      <View role="radiogroup" accessibilityLabel="Motif de l'annulation" style={styles.motifs}>
        {motifs.map((item) => {
          const checked = item.key === motif;
          return (
            <Pressable
              key={item.key}
              accessibilityRole="radio"
              aria-checked={checked}
              onPress={() => {
                setMotif(item.key);
                setError(undefined);
              }}
              style={[styles.motif, checked && styles.motifChecked]}
            >
              <Text style={[styles.motifLabel, checked && styles.motifLabelChecked]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {motif === 'autre' && <TextField label="Précisez le motif" value={precision} onChangeText={setPrecision} maxLength={200} />}
      <Paragraph>
        {inscrits === 0
          ? "Personne n'est inscrit à cette séance."
          : inscrits === 1
            ? "1 inscrit sera prévenu par email. La séance lui est rendue sur sa carte."
            : `${inscrits} inscrits seront prévenus par email. La séance leur est rendue sur leur carte.`}
      </Paragraph>
      {error !== undefined && (
        <Text role="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <Button label="Confirmer l'annulation" variant="secondary" loading={sending} onPress={cancel} />
      <View style={styles.center}>
        <LinkButton label="Garder la séance" onPress={() => setOpen(false)} />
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
  // The app names the tab « Séances ».
  const inApp = Platform.OS !== 'web';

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
          note={deadlineOpen ? (inApp ? "Depuis l'onglet Séances" : 'Depuis « Mes réservations »') : 'La séance reste débitée'}
        />
      </View>
      <Button label={inApp ? 'Voir mes séances' : 'Voir mes réservations'} onPress={onReservations} />
      <View style={styles.center}>
        <LinkButton label="Retour au planning" onPress={onPlanning} />
      </View>
    </View>
  );
}

// A square that pops in, then a check that draws itself. Skipped when the system asks for reduced motion.
function SuccessMark() {
  const box = useRef(new Animated.Value(0)).current;
  const check = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const useNativeDriver = Platform.OS !== 'web';
    // The check starts during the bounce: waiting for the spring to settle takes almost two seconds.
    const animation = Animated.parallel([
      Animated.spring(box, { toValue: 1, friction: 5, tension: 90, useNativeDriver }),
      Animated.timing(check, { toValue: 1, delay: 250, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver }),
    ]);
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) {
        box.setValue(1);
        check.setValue(1);
      } else {
        animation.start();
      }
    });
    return () => animation.stop();
  }, [box, check]);

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.mark,
        { opacity: box, transform: [{ scale: box.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] },
      ]}
    >
      <Animated.View
        style={[
          styles.check,
          {
            opacity: check,
            transform: [{ rotate: '-45deg' }, { scale: check.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }],
          },
        ]}
      />
    </Animated.View>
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
  // The sheet takes the height of its content, so nothing here stretches.
  sheet: {
    backgroundColor: colors.surface,
  },
  sheetScroll: {
    flexGrow: 0,
  },
  sheetContent: {
    paddingBottom: space.xl,
  },
  page: {
    width: '100%',
    maxWidth: MAX_WIDTH,
    alignSelf: 'center',
    paddingHorizontal: space.xl,
  },
  content: {
    gap: space.xl,
    paddingTop: Platform.OS === 'web' ? space.xxl : space.s,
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
  sheetDay: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.muted,
  },
  facts: {
    flexDirection: 'row',
    marginTop: space.s,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  fact: {
    flex: 1,
    gap: 2,
    paddingVertical: space.m,
  },
  factLabel: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.muted,
  },
  factValue: {
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.text,
  },
  close: {
    alignSelf: 'flex-end',
    minHeight: sizes.touch,
    justifyContent: 'center',
  },
  closeLabel: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.primary,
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
  rowStacked: {
    flexDirection: 'column',
    gap: 2,
    paddingVertical: space.m,
  },
  rowValueStacked: {
    alignItems: 'flex-start',
  },
  left: {
    textAlign: 'left',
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
  cancel: {
    gap: space.m,
    paddingTop: space.xl,
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
  },
  motifs: {
    gap: space.s,
  },
  motif: {
    minHeight: sizes.control,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  motifChecked: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  motifLabel: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.primary,
  },
  motifLabelChecked: {
    color: colors.surface,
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
  mark: {
    width: 76,
    height: 76,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  check: {
    width: 34,
    height: 18,
    marginTop: -space.s,
    borderLeftWidth: 5,
    borderBottomWidth: 5,
    borderColor: colors.accent,
  },
});
