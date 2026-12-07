import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../../api/client';
import { Button } from '../../../components/Button';
import { EmptyState } from '../../../components/EmptyState';
import { isActive } from '../../../components/isActive';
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

// The phone version of C4 (UC07, UC08): the client's sessions, one line each, cancelled from the line itself.
export default function MyReservations() {
  const router = useRouter();
  const [reservations, setReservations] = useState<Reservation[]>();
  const [loadError, setLoadError] = useState<string>();
  const [tab, setTab] = useState<Tab>('coming');
  const [message, setMessage] = useState<{ text: string; error: boolean }>();
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<Reservation[]>('/reservations', { signal: controller.signal })
        .then(
          (data) => {
            setReservations(data);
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

  const cancel = async (reservation: Reservation) => {
    try {
      await api(`/reservations/${reservation.id}`, { method: 'DELETE' });
      setMessage({ text: `Réservation annulée. La séance revient sur votre carte ${reservation.activite}.`, error: false });
      setAttempt((count) => count + 1);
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
      ) : shown.length === 0 ? (
        tab === 'coming' ? (
          <EmptyState picture="calendar" title="Aucune séance à venir" text="Choisissez un créneau dans le planning : il apparaîtra ici.">
            <Button label="Voir le planning" onPress={() => router.navigate('/planning')} />
          </EmptyState>
        ) : (
          <EmptyState picture="clock" title="Pas encore de séance passée" text="Vos séances terminées s'afficheront ici." />
        )
      ) : (
        <View>
          {shown.map((reservation) => (
            <ReservationRow
              key={reservation.id}
              reservation={reservation}
              past={tab === 'past'}
              onOpen={() => router.push(`/seance/${reservation.seanceId}`)}
              onCancel={() => ask(reservation)}
            />
          ))}
        </View>
      )}
    </ScrollView>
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
    backgroundColor: colors.surface,
  },
  page: {
    gap: space.l,
    paddingHorizontal: space.xl,
    paddingTop: space.s,
  },
  // The iOS segmented control: a grey track, the chosen segment raised in white.
  segments: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: radius.m,
    backgroundColor: colors.surfaceAlt,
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
    backgroundColor: colors.surfaceAlt,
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
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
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
