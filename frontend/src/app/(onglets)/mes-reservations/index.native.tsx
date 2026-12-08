import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { ReactNode, useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { cancelledIds, useSeanceAlerts, WaitingEntry } from '../../../alerts/SeanceAlerts';
import { api, ApiError } from '../../../api/client';
import { Button } from '../../../components/Button';
import { EmptyState } from '../../../components/EmptyState';
import { isActive } from '../../../components/isActive';
import { SectionTitle } from '../../../components/SectionTitle';
import { colors, fonts, radius, sizes, space } from '../../../theme';
import { dayOf, formatDayNumber, formatDeadline, formatLongDay, formatTime, formatWeekday, today } from '../../../utils/dates';

type Reservation = {
  id: number;
  seanceId: number;
  activite: string;
  debut: string;
  fin: string;
  limiteAnnulation: string;
  seanceAnnulee: boolean;
};

type Tab = 'coming' | 'past';

// "1re", "2e": the client's place on a waiting list.
function ordinal(position: number): string {
  return position === 1 ? '1re' : `${position}e`;
}

// The phone version of C4 (UC07, UC08): the client's sessions, one line each, cancelled from the line itself,
// then the waiting lists they are on, where a place offered is taken or refused.
export default function MyReservations() {
  const router = useRouter();
  const { refresh, markSeen } = useSeanceAlerts();
  const [reservations, setReservations] = useState<Reservation[]>();
  const [waiting, setWaiting] = useState<WaitingEntry[]>([]);
  const [busy, setBusy] = useState<number>();
  const [loadError, setLoadError] = useState<string>();
  const [tab, setTab] = useState<Tab>('coming');
  const [message, setMessage] = useState<{ text: string; error: boolean }>();
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      Promise.all([
        api<Reservation[]>('/reservations', { signal: controller.signal }),
        api<WaitingEntry[]>('/liste-attente', { signal: controller.signal }),
      ])
        .then(
          ([data, lists]) => {
            setReservations(data);
            setWaiting(lists);
            setLoadError(undefined);
            // Shown on this screen: the cancellations no longer count in the tab's badge.
            markSeen(cancelledIds(data));
          },
          (failure: ApiError) => {
            if (!controller.signal.aborted) setLoadError(failure.message);
          },
        )
        .finally(() => {
          if (!controller.signal.aborted) setRefreshing(false);
        });
      return () => controller.abort();
    }, [attempt, markSeen]),
  );

  const reload = () => {
    setAttempt((count) => count + 1);
    refresh();
  };
  const take = async (entry: WaitingEntry) => {
    setMessage(undefined);
    setBusy(entry.seanceId);
    try {
      await api(`/seances/${entry.seanceId}/liste-attente/confirmer`, { method: 'POST' });
      setMessage({ text: `Place réservée : ${entry.activite}, ${formatLongDay(dayOf(entry.debut)).toLowerCase()} à ${formatTime(entry.debut)}.`, error: false });
    } catch (failure) {
      setMessage({ text: (failure as ApiError).message, error: true });
    } finally {
      setBusy(undefined);
      reload();
    }
  };
  const leave = async (entry: WaitingEntry) => {
    try {
      await api(`/seances/${entry.seanceId}/liste-attente`, { method: 'DELETE' });
      setMessage({
        text: entry.statut === 'place_proposee' ? 'Place refusée : elle est proposée à la personne suivante.' : `Vous avez quitté la liste d'attente.`,
        error: false,
      });
    } catch (failure) {
      setMessage({ text: (failure as ApiError).message, error: true });
    } finally {
      reload();
    }
  };
  const askLeave = (entry: WaitingEntry) => {
    setMessage(undefined);
    const offered = entry.statut === 'place_proposee';
    Alert.alert(
      offered ? 'Refuser cette place ?' : "Quitter la liste d'attente ?",
      `${entry.activite}, ${formatLongDay(dayOf(entry.debut)).toLowerCase()} à ${formatTime(entry.debut)}.`,
      [
        { text: offered ? 'Garder la place' : 'Rester sur la liste', style: 'cancel' },
        { text: offered ? 'Refuser la place' : 'Quitter la liste', style: 'destructive', onPress: () => leave(entry) },
      ],
    );
  };

  const cancel = async (reservation: Reservation) => {
    try {
      await api(`/reservations/${reservation.id}`, { method: 'DELETE' });
      setMessage({ text: `Réservation annulée. La séance revient sur votre carte ${reservation.activite}.`, error: false });
      reload();
    } catch (failure) {
      setMessage({ text: (failure as ApiError).message, error: true });
    }
  };
  const ask = (reservation: Reservation) => {
    setMessage(undefined);
    Alert.alert(
      'Annuler cette séance ?',
      `${reservation.activite}, ${formatLongDay(dayOf(reservation.debut)).toLowerCase()} à ${formatTime(reservation.debut)}. La séance revient sur votre carte.`,
      [
        { text: 'Garder ma place', style: 'cancel' },
        { text: 'Annuler la séance', style: 'destructive', onPress: () => cancel(reservation) },
      ],
    );
  };

  const now = new Date();
  const coming = reservations?.filter((reservation) => new Date(reservation.fin) > now) ?? [];
  const past = (reservations?.filter((reservation) => new Date(reservation.fin) <= now) ?? []).reverse();
  const shown = tab === 'coming' ? coming : past;
  const offers = waiting.filter((entry) => entry.statut === 'place_proposee');
  const queued = waiting.filter((entry) => entry.statut === 'en_attente');
  const waitingRow = (entry: WaitingEntry) => (
    <WaitingRow key={entry.seanceId} entry={entry} busy={busy === entry.seanceId} onTake={() => take(entry)} onLeave={() => askLeave(entry)} />
  );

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
      <View role="tablist" style={styles.segments}>
        <Segment
          label={`À venir${reservations === undefined ? '' : ` · ${coming.length}`}`}
          selected={tab === 'coming'}
          onPress={() => setTab('coming')}
        />
        <Segment label="Passées" selected={tab === 'past'} onPress={() => setTab('past')} />
      </View>

      {message !== undefined && (
        <Text role="alert" style={[styles.message, message.error && styles.messageError]}>
          {message.text}
        </Text>
      )}

      {loadError !== undefined && reservations !== undefined && (
        <Text role="alert" style={[styles.message, styles.messageError]}>
          {loadError}
        </Text>
      )}

      {loadError !== undefined && reservations === undefined ? (
        <EmptyState picture="offline" title="Séances indisponibles" text={loadError}>
          <Button label="Réessayer" variant="secondary" onPress={() => setAttempt((count) => count + 1)} />
        </EmptyState>
      ) : reservations === undefined ? (
        <ActivityIndicator color={colors.primary} style={styles.loading} />
      ) : shown.length === 0 && (tab === 'past' || waiting.length === 0) ? (
        tab === 'coming' ? (
          <EmptyState picture="calendar" title="Aucune séance à venir" text="Choisissez un créneau dans le planning : il apparaîtra ici.">
            <Button label="Voir le planning" onPress={() => router.navigate('/planning')} />
          </EmptyState>
        ) : (
          <EmptyState picture="clock" title="Pas encore de séance passée" text="Vos séances terminées s'afficheront ici." />
        )
      ) : (
        <>
          {tab === 'coming' && offers.length > 0 && (
            <Group title="Place à confirmer" footer="Sans réponse avant l'heure indiquée, la place est proposée à la personne suivante.">
              {offers.map(waitingRow)}
            </Group>
          )}
          {shown.length > 0 && (
            <Group title={tab === 'coming' ? 'Mes réservations' : 'Séances passées'}>
              {shown.map((reservation) => (
                <ReservationRow
                  key={reservation.id}
                  reservation={reservation}
                  past={tab === 'past'}
                  onOpen={() => router.push(`/seance/${reservation.seanceId}`)}
                  onCancel={() => ask(reservation)}
                />
              ))}
            </Group>
          )}
          {tab === 'coming' && queued.length > 0 && (
            <Group title="Liste d'attente" footer="Si une place se libère, nous vous prévenons par email et elle vous est gardée quelques heures.">
              {queued.map(waitingRow)}
            </Group>
          )}
        </>
      )}
    </ScrollView>
  );
}

// A titled block of lines on white, as in the phone's own settings, with an optional note under it.
function Group({ title, footer, children }: { title: string; footer?: string; children: ReactNode[] }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <SectionTitle>{`${title} · ${children.length}`}</SectionTitle>
      </View>
      <View style={styles.group}>
        {children.map((child, index) => (
          <View key={index} style={index > 0 && styles.separator}>
            {child}
          </View>
        ))}
      </View>
      {footer !== undefined && <Text style={styles.footer}>{footer}</Text>}
    </View>
  );
}

// A session the client waits for: their place in the list, or the place offered and the time to answer by.
function WaitingRow({ entry, busy, onTake, onLeave }: { entry: WaitingEntry; busy: boolean; onTake: () => void; onLeave: () => void }) {
  const day = dayOf(entry.debut);
  const offered = entry.statut === 'place_proposee';
  return (
    <View style={styles.waitingRow}>
      <View style={styles.waitingLine}>
        <View style={styles.date}>
          <Text style={styles.weekday}>{formatWeekday(day)}</Text>
          <Text style={styles.dayNumber}>{formatDayNumber(day)}</Text>
        </View>
        <View style={styles.rowText}>
          <Text style={styles.activity} numberOfLines={1}>
            {entry.activite}
          </Text>
          <Text style={styles.detail}>
            {formatTime(entry.debut)} à {formatTime(entry.fin)}
          </Text>
          {offered ? (
            entry.expireLe !== null && <Text style={styles.offered}>Répondez avant le {formatDeadline(entry.expireLe)}</Text>
          ) : (
            <Text style={styles.position}>{ordinal(entry.position ?? 1)} sur la liste</Text>
          )}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={offered ? `Refuser la place de ${entry.activite}` : `Quitter la liste d'attente de ${entry.activite}`}
          onPress={onLeave}
          disabled={busy}
          hitSlop={space.s}
          style={styles.cancel}
        >
          {(state) => (
            <Text style={[styles.cancelLabel, isActive(state) && styles.cancelLabelActive]}>{offered ? 'Refuser' : 'Quitter'}</Text>
          )}
        </Pressable>
      </View>
      {offered && <Button label="Prendre la place" loading={busy} onPress={onTake} />}
    </View>
  );
}

function Segment({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      role="tab"
      aria-selected={selected}
      onPress={onPress}
      style={(state) => [styles.segment, selected ? styles.segmentSelected : isActive(state) && styles.segmentActive]}
    >
      <Text style={[styles.segmentLabel, selected && styles.segmentLabelSelected]}>{label}</Text>
    </Pressable>
  );
}

// The day, the activity and its hours, then what the client can still do about it.
function ReservationRow({
  reservation,
  past,
  onOpen,
  onCancel,
}: {
  reservation: Reservation;
  past: boolean;
  onOpen: () => void;
  onCancel: () => void;
}) {
  const day = dayOf(reservation.debut);
  const cancellable = !past && !reservation.seanceAnnulee && new Date(reservation.limiteAnnulation) > new Date();
  const dimmed = past || reservation.seanceAnnulee;

  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${reservation.activite}, ${formatLongDay(day)} à ${formatTime(reservation.debut)}`}
        onPress={onOpen}
        style={(state) => [styles.rowMain, isActive(state) && styles.rowActive]}
      >
        <View style={styles.date}>
          <Text style={styles.weekday}>{formatWeekday(day)}</Text>
          <Text style={[styles.dayNumber, dimmed && styles.muted]}>{formatDayNumber(day)}</Text>
        </View>
        <View style={styles.rowText}>
          <Text style={[styles.activity, dimmed && styles.muted]} numberOfLines={1}>
            {reservation.activite}
          </Text>
          <Text style={styles.detail}>
            {day === today() ? "Aujourd'hui · " : ''}
            {formatTime(reservation.debut)} à {formatTime(reservation.fin)}
          </Text>
          {reservation.seanceAnnulee ? (
            <Text style={styles.cancelled}>Annulée par le centre</Text>
          ) : (
            !past && (
              <Text style={styles.small}>
                {cancellable
                  ? `Annulation gratuite jusqu'au ${formatDeadline(reservation.limiteAnnulation)}`
                  : "Délai d'annulation dépassé"}
              </Text>
            )
          )}
        </View>
      </Pressable>
      {cancellable && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Annuler la séance de ${reservation.activite}`}
          onPress={onCancel}
          hitSlop={space.s}
          style={styles.cancel}
        >
          {(state) => <Text style={[styles.cancelLabel, isActive(state) && styles.cancelLabelActive]}>Annuler</Text>}
        </Pressable>
      )}
      {!past && !reservation.seanceAnnulee && !cancellable && (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Appeler l'accueil"
          onPress={() => Linking.openURL('tel:+3223553324')}
          hitSlop={space.s}
          style={styles.cancel}
        >
          <Text style={styles.cancelLabel}>Appeler</Text>
        </Pressable>
      )}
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
    paddingHorizontal: space.l,
    paddingTop: space.s,
    paddingBottom: space.xxl,
  },
  // The iOS segmented control: a grey track, the chosen segment raised in white.
  segments: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: radius.m,
    backgroundColor: colors.border,
  },
  segment: {
    flex: 1,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.s,
  },
  segmentSelected: {
    backgroundColor: colors.surface,
  },
  segmentActive: {
    opacity: 0.6,
  },
  segmentLabel: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.muted,
  },
  segmentLabelSelected: {
    color: colors.primary,
  },
  message: {
    padding: space.l,
    borderRadius: radius.m,
    backgroundColor: colors.surface,
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.primary,
  },
  messageError: {
    color: colors.error,
  },
  loading: {
    paddingVertical: space.xxl,
  },
  section: {
    gap: space.s,
  },
  sectionHeader: {
    paddingHorizontal: space.xs,
  },
  group: {
    paddingLeft: space.m,
    borderRadius: radius.l,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  separator: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  footer: {
    paddingHorizontal: space.xs,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 20,
    color: colors.muted,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    paddingRight: space.m,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.m,
  },
  rowActive: {
    backgroundColor: colors.surfaceAlt,
  },
  date: {
    width: 44,
    alignItems: 'center',
  },
  weekday: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.muted,
  },
  dayNumber: {
    fontFamily: fonts.extrabold,
    fontSize: 22,
    color: colors.primary,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  activity: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    color: colors.text,
  },
  detail: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.text,
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.muted,
  },
  cancelled: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.error,
  },
  muted: {
    color: colors.muted,
  },
  waitingRow: {
    gap: space.s,
    paddingRight: space.m,
    paddingBottom: space.m,
  },
  position: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.primary,
  },
  waitingLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingTop: space.m,
  },
  offered: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.error,
  },
  cancel: {
    minHeight: sizes.touch,
    justifyContent: 'center',
    paddingHorizontal: space.xs,
  },
  cancelLabel: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.primary,
  },
  cancelLabelActive: {
    color: colors.error,
  },
});
