import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ReactNode, useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { agendaUrl, api, ApiError } from '../../api/client';
import { isStaffOnly, useAuth } from '../../auth/AuthProvider';
import { useCart } from '../../cart/CartProvider';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { isActive } from '../../components/isActive';
import { LinkButton } from '../../components/LinkButton';
import { missingLabel } from '../../components/SeanceStatus';
import { SuccessMark } from '../../components/SuccessMark';
import { ActiviteFormules, Formule } from '../../data/formules';
import { colors, fonts, radius, space } from '../../theme';
import { Day, dayOf, formatDeadline, formatLongDay, formatTime, toLongDate } from '../../utils/dates';
import { formatPassDetail, formatPrice } from '../../utils/prices';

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

// The phone version of C3 (UC06): a page pushed over the planning, the session at the top, then what booking it means,
// and the one action at the bottom. Without a card for the activity, its passes are offered right here.
export default function SeanceScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { roles } = useAuth();
  const { bottom } = useSafeAreaInsets();
  const [seance, setSeance] = useState<Seance>();
  const [loadError, setLoadError] = useState<string>();
  const [error, setError] = useState<string>();
  const [booking, setBooking] = useState<Booking>();
  const [cancelled, setCancelled] = useState(false);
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
    setCancelled(false);
    try {
      setBooking(await api<Booking>('/reservations', { method: 'POST', body: { seanceId: seance.id } }));
    } catch (failure) {
      const apiError = failure as ApiError;
      setError(apiError.message);
      // The session or the pass changed since the page was loaded: show what is true now.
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
      setAttempt((count) => count + 1);
    }
  };

  const cancel = async () => {
    setSending(true);
    setError(undefined);
    try {
      const reservation = (await api<{ id: number; seanceId: number }[]>('/reservations')).find((mine) => mine.seanceId === Number(id));
      if (reservation !== undefined) {
        await api(`/reservations/${reservation.id}`, { method: 'DELETE' });
        setCancelled(true);
      }
    } catch (failure) {
      setError((failure as ApiError).message);
    } finally {
      setSending(false);
      setAttempt((count) => count + 1);
    }
  };

  if (seance === undefined) {
    return (
      <ScrollView style={styles.root} contentContainerStyle={styles.page} contentInsetAdjustmentBehavior="automatic">
        <Stack.Screen options={{ title: 'Séance' }} />
        {loadError === undefined ? (
          <ActivityIndicator color={colors.primary} style={styles.loading} />
        ) : (
          <EmptyState picture="offline" title="Séance indisponible" text={loadError}>
            <Button label="Réessayer" variant="secondary" onPress={() => setAttempt((count) => count + 1)} />
          </EmptyState>
        )}
      </ScrollView>
    );
  }

  if (booking !== undefined) {
    const left = booking.credit.seancesRestantes;
    const deadlineOpen = new Date(booking.limiteAnnulation) > new Date();
    return (
      <View style={styles.root}>
        <Stack.Screen options={{ title: seance.activite, headerBackVisible: false, gestureEnabled: false }} />
        <ScrollView contentContainerStyle={[styles.page, styles.booked]} contentInsetAdjustmentBehavior="automatic">
          <View accessibilityLiveRegion="polite" style={styles.bookedHeading}>
            <SuccessMark />
            <Text role="heading" style={styles.bookedTitle}>
              Place réservée
            </Text>
            <Text style={styles.bookedWhat}>
              {seance.activite}, {formatLongDay(dayOf(seance.debut)).toLowerCase()} à {formatTime(seance.debut)}
            </Text>
          </View>
          <Group>
            <Line label="Il vous reste" value={left === null ? 'Séances illimitées' : `${left} ${left === 1 ? 'séance' : 'séances'}`} />
            <Line
              label="Annulation gratuite"
              value={deadlineOpen ? `Jusqu'au ${formatDeadline(booking.limiteAnnulation)}` : 'Délai dépassé'}
              note={deadlineOpen ? "Depuis l'onglet Séances" : 'La séance reste débitée'}
            />
            <AgendaLine seanceId={seance.id} />
          </Group>
        </ScrollView>
        <View style={[styles.bar, { paddingBottom: space.l + bottom }]}>
          <Button label="Voir mes réservations" onPress={() => router.replace('/mes-reservations')} />
          <LinkButton label="Retour au planning" onPress={back} />
        </View>
      </View>
    );
  }

  const started = new Date(seance.debut) <= new Date();
  const full = seance.placesLibres <= 0;
  const minutes = Math.round((new Date(seance.fin).getTime() - new Date(seance.debut).getTime()) / 60000);
  const deadlineOpen = new Date(seance.limiteAnnulation) > new Date();

  let status: { label: string; tone: 'open' | 'few' | 'closed' };
  if (seance.annulee) status = { label: 'Annulée', tone: 'closed' };
  else if (started) status = { label: 'Terminée', tone: 'closed' };
  else if (seance.reservee) status = { label: 'Place réservée', tone: 'open' };
  else if (full) status = { label: 'Complet', tone: 'closed' };
  else if (seance.placesLibres <= 3)
    status = { label: `Plus que ${seance.placesLibres} ${seance.placesLibres === 1 ? 'place' : 'places'}`, tone: 'few' };
  else status = { label: `${seance.placesLibres} places libres sur ${seance.capacite}`, tone: 'open' };

  let content: ReactNode;
  let action: ReactNode;
  if (isStaffOnly(roles)) {
    content = <Note>Les réservations et les présences se gèrent depuis le site, à l'accueil.</Note>;
  } else if (seance.annulee) {
    content = <Note>Le centre a annulé cette séance. Choisissez un autre créneau dans le planning.</Note>;
  } else if (started) {
    content = <Note>Cette séance a déjà commencé.</Note>;
  } else if (seance.reservee) {
    content = (
      <Group footer={deadlineOpen ? undefined : "Un empêchement ? Appelez l'accueil."}>
        <Line label="Annulation gratuite" value={deadlineOpen ? `Jusqu'au ${formatDeadline(seance.limiteAnnulation)}` : 'Délai dépassé'} />
        <AgendaLine seanceId={seance.id} />
      </Group>
    );
    action = deadlineOpen ? (
      <Button
        label="Annuler ma réservation"
        variant="secondary"
        loading={sending}
        onPress={() =>
          Alert.alert(
            'Annuler cette réservation ?',
            `${seance.activite}, ${formatLongDay(dayOf(seance.debut)).toLowerCase()} à ${formatTime(seance.debut)}. La séance revient sur votre carte.`,
            [
              { text: 'Garder ma place', style: 'cancel' },
              { text: 'Annuler ma réservation', style: 'destructive', onPress: cancel },
            ],
          )
        }
      />
    ) : (
      <Button label="Appeler l'accueil" variant="secondary" onPress={() => Linking.openURL('tel:+3223553324')} />
    );
  } else if (full && seance.positionAttente !== null) {
    content = (
      <Group footer="Si une place se libère, nous vous écrivons. Elle vous est gardée jusqu'à 2 heures.">
        <Line label="Liste d'attente" value={`Position ${seance.positionAttente}`} />
      </Group>
    );
    action = <Button label="Me retirer de la liste" variant="secondary" loading={sending} onPress={() => changeWaitingList('DELETE')} />;
  } else if (full && seance.credit !== null) {
    content = (
      <Note>
        Inscrivez-vous sur la liste d'attente : si une place se libère, nous vous écrivons et elle vous est gardée jusqu'à 2 heures.
      </Note>
    );
    action = <Button label="M'inscrire sur la liste d'attente" loading={sending} onPress={() => changeWaitingList('POST')} />;
  } else if (full) {
    content = <Note>Choisissez un autre créneau dans le planning.</Note>;
  } else if (seance.credit === null) {
    content = <Passes activite={seance.activite} />;
  } else {
    const left = seance.credit.seancesRestantes;
    content = (
      <Group title="Votre réservation">
        <Line
          label="Séance prise sur"
          value={seance.credit.formule}
          note={left === null ? 'Séances illimitées' : `Il vous en restera ${left - 1}`}
        />
        <Line
          label="Carte valable jusqu'au"
          value={toLongDate(seance.credit.dateFin)}
          note={seance.credit.demarree ? undefined : 'Votre carte démarre avec cette réservation'}
        />
        <Line
          label="Annulation gratuite"
          value={deadlineOpen ? `Jusqu'au ${formatDeadline(seance.limiteAnnulation)}` : 'Délai dépassé'}
          note={deadlineOpen ? undefined : 'La séance reste débitée'}
        />
      </Group>
    );
    action = <Button label="Réserver ma place" loading={sending} onPress={book} />;
  }

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ title: seance.activite }} />
      <ScrollView contentContainerStyle={styles.page} contentInsetAdjustmentBehavior="automatic">
        <View style={styles.summary}>
          <Text style={styles.day}>{formatLongDay(dayOf(seance.debut))}</Text>
          <Text role="heading" style={styles.time}>
            {formatTime(seance.debut)} – {formatTime(seance.fin)}
          </Text>
          <Text style={styles.duration}>
            {seance.activite} · {minutes} min
          </Text>
          <Text style={[styles.status, styles[status.tone]]}>{status.label}</Text>
          {seance.manquants !== null && <Text style={[styles.status, styles.few]}>{missingLabel(seance.manquants)}</Text>}
        </View>
        {cancelled && !seance.reservee && (
          <Text role="alert" style={styles.cancelled}>
            Réservation annulée. La séance revient sur votre carte {seance.activite}.
          </Text>
        )}
        {content}
        {error !== undefined && (
          <Text role="alert" style={styles.error}>
            {error}
          </Text>
        )}
      </ScrollView>
      {action !== undefined && <View style={[styles.bar, { paddingBottom: space.l + bottom }]}>{action}</View>}
    </View>
  );
}

// Without a card for this activity: its passes. One tap puts it in the cart and opens the order, to come back and book.
function Passes({ activite }: { activite: string }) {
  const router = useRouter();
  const cart = useCart();
  const [formules, setFormules] = useState<Formule[]>();
  const [loadError, setLoadError] = useState<string>();

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<ActiviteFormules[]>('/formules', { signal: controller.signal }).then(
        (activities) => setFormules(activities.find((activity) => activity.nom === activite)?.formules ?? []),
        (failure: ApiError) => {
          if (!controller.signal.aborted) setLoadError(failure.message);
        },
      );
      return () => controller.abort();
    }, [activite]),
  );

  const footer = `Pas de carte en ${activite.toLowerCase()} pour cette date. Après le paiement, vous revenez ici pour réserver : la carte démarre à votre première réservation.`;
  if (loadError !== undefined) return <Note>{loadError}</Note>;
  if (formules === undefined) return <ActivityIndicator color={colors.primary} />;
  if (formules.length === 0) return <Note>{footer} Demandez une formule à l'accueil.</Note>;

  return (
    <Group title="Choisissez une formule" footer={footer}>
      {formules.map((formule) => (
        <Pressable
          key={formule.id}
          accessibilityRole="button"
          accessibilityLabel={`Acheter ${formule.nom}, ${formatPrice(formule.prix)}`}
          onPress={() => {
            // Coming back to buy the same pass must not order it twice.
            if (!cart.lines.some((line) => line.formuleId === formule.id)) {
              cart.add({ formuleId: formule.id, activite, nom: formule.nom, prix: formule.prix });
            }
            router.push('/paiement');
          }}
          style={(state) => [styles.line, isActive(state) && styles.lineActive]}
        >
          <View style={styles.lineText}>
            <Text style={styles.value}>{formule.nom}</Text>
            <Text style={styles.label}>{formatPassDetail(formule)}</Text>
          </View>
          <Text style={styles.price}>{formatPrice(formule.prix)}</Text>
          <Text style={styles.add}>Acheter</Text>
        </Pressable>
      ))}
    </Group>
  );
}

function Group({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      {title !== undefined && (
        <Text role="heading" style={styles.sectionTitle}>
          {title}
        </Text>
      )}
      <View style={styles.group}>{children}</View>
      {footer !== undefined && <Text style={styles.footer}>{footer}</Text>}
    </View>
  );
}

function Line({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <View style={styles.line}>
      <View style={styles.lineText}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.value}>{value}</Text>
        {note !== undefined && <Text style={styles.label}>{note}</Text>}
      </View>
    </View>
  );
}

// The phone's browser receives the .ics file and hands it to the calendar.
function AgendaLine({ seanceId }: { seanceId: number }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => Linking.openURL(agendaUrl(seanceId))}
      style={(state) => [styles.line, isActive(state) && styles.lineActive]}
    >
      <Text style={styles.add}>Ajouter à mon agenda</Text>
    </Pressable>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <Text style={styles.note}>{children}</Text>;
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
  loading: {
    paddingVertical: space.xxl,
  },
  summary: {
    gap: space.xs,
    padding: space.l,
    borderRadius: radius.l,
    backgroundColor: colors.surface,
  },
  day: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.muted,
  },
  time: {
    fontFamily: fonts.extrabold,
    fontSize: 30,
    lineHeight: 36,
    color: colors.primary,
  },
  duration: {
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.text,
  },
  status: {
    alignSelf: 'flex-start',
    marginTop: space.s,
    paddingHorizontal: space.m,
    paddingVertical: space.xs,
    borderRadius: radius.s,
    overflow: 'hidden',
    fontFamily: fonts.semibold,
    fontSize: 14,
  },
  open: {
    backgroundColor: colors.surfaceAlt,
    color: colors.primary,
  },
  few: {
    backgroundColor: colors.accent,
    color: colors.primary,
  },
  closed: {
    backgroundColor: colors.surfaceAlt,
    color: colors.muted,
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
  line: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.m,
    paddingHorizontal: space.l,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  lineActive: {
    backgroundColor: colors.surfaceAlt,
  },
  lineText: {
    flex: 1,
    gap: 2,
  },
  label: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  value: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    color: colors.text,
  },
  price: {
    fontFamily: fonts.bold,
    fontSize: 17,
    color: colors.text,
  },
  add: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.primary,
  },
  footer: {
    paddingHorizontal: space.xs,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 20,
    color: colors.muted,
  },
  note: {
    paddingHorizontal: space.xs,
    fontFamily: fonts.regular,
    fontSize: 16,
    lineHeight: 24,
    color: colors.muted,
  },
  cancelled: {
    paddingHorizontal: space.xs,
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.primary,
  },
  error: {
    paddingHorizontal: space.xs,
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.error,
  },
  bar: {
    gap: space.s,
    paddingTop: space.l,
    paddingHorizontal: space.l,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  booked: {
    gap: space.xxl,
  },
  bookedHeading: {
    alignItems: 'center',
    gap: space.m,
    paddingTop: space.xl,
  },
  bookedTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 28,
    color: colors.primary,
  },
  bookedWhat: {
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.text,
    textAlign: 'center',
  },
});
