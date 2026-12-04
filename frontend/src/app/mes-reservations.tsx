import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { AppHeader } from '../components/AppHeader';
import { Button } from '../components/Button';
import { LinkButton } from '../components/LinkButton';
import { Paragraph } from '../components/Paragraph';
import { Tag } from '../components/Tag';
import { Title } from '../components/Title';
import { colors, fonts, sizes, space } from '../theme';
import { dayOf, formatDayNumber, formatDeadline, formatLongDay, formatTime, formatWeekday, today } from '../utils/dates';

const WIDE = 900;
// Non-breaking spaces: the number must not be split across two lines.
const PHONE = '02\u00a0355\u00a033\u00a024';
const MAX_WIDTH = 1200;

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

// C4 (UC07, UC08): the client's bookings, and cancelling one before its deadline.
export default function MyReservations() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const [reservations, setReservations] = useState<Reservation[]>();
  const [loadError, setLoadError] = useState<string>();
  const [tab, setTab] = useState<Tab>('coming');
  const [confirming, setConfirming] = useState<number>();
  const [cancelling, setCancelling] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean }>();
  const [attempt, setAttempt] = useState(0);

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<Reservation[]>('/reservations', { signal: controller.signal }).then(
        (data) => {
          setReservations(data);
          setLoadError(undefined);
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setLoadError(failure.message);
        },
      );
      return () => controller.abort();
    }, [attempt]),
  );

  const cancel = async (reservation: Reservation) => {
    setCancelling(true);
    try {
      await api(`/reservations/${reservation.id}`, { method: 'DELETE' });
      setMessage({ text: `Réservation annulée. La séance revient sur votre carte ${reservation.activite}.`, error: false });
    } catch (failure) {
      setMessage({ text: (failure as ApiError).message, error: true });
    } finally {
      setCancelling(false);
      setConfirming(undefined);
      setAttempt((count) => count + 1);
    }
  };

  const now = new Date();
  const coming = reservations?.filter((reservation) => new Date(reservation.fin) > now) ?? [];
  const past = (reservations?.filter((reservation) => new Date(reservation.fin) <= now) ?? []).reverse();
  const shown = tab === 'coming' ? coming : past;

  const cancelArea = (reservation: Reservation) => (
    <CancelArea
      reservation={reservation}
      confirming={confirming === reservation.id}
      busy={cancelling}
      onAsk={() => {
        setMessage(undefined);
        setConfirming(reservation.id);
      }}
      onConfirm={() => cancel(reservation)}
      onKeep={() => setConfirming(undefined)}
    />
  );

  return (
    <View style={styles.root}>
      <AppHeader />
      <ScrollView style={styles.scroll} contentContainerStyle={[styles.page, styles.content]}>
        <View style={[styles.top, wide && styles.topWide]}>
          <Title>Mes réservations</Title>
          <View role="tablist" style={styles.tabs}>
            <TabButton label="À venir" selected={tab === 'coming'} onPress={() => setTab('coming')} />
            <TabButton label="Passées" selected={tab === 'past'} onPress={() => setTab('past')} />
          </View>
        </View>

        {message !== undefined && (
          <Text role="alert" style={[styles.message, message.error && styles.messageError]}>
            {message.text}
          </Text>
        )}

        {loadError !== undefined && reservations === undefined ? (
          <View style={styles.empty}>
            <Text role="alert" style={styles.error}>
              {loadError}
            </Text>
            <LinkButton label="Réessayer" onPress={() => setAttempt((count) => count + 1)} />
          </View>
        ) : reservations === undefined ? (
          <Paragraph>Chargement de vos réservations…</Paragraph>
        ) : shown.length === 0 ? (
          <View style={styles.empty}>
            <Paragraph>{tab === 'coming' ? "Vous n'avez pas de réservation à venir." : "Vous n'avez pas encore de séance passée."}</Paragraph>
            {tab === 'coming' && (
              <View style={styles.inlineButton}>
                <Button label="Voir le planning" onPress={() => router.push('/planning')} />
              </View>
            )}
          </View>
        ) : wide ? (
          <View style={styles.table}>
            <View style={[styles.tableRow, styles.tableHead]}>
              {['Date', 'Activité', 'Horaire', tab === 'coming' ? 'Annulation' : ''].map((label, index) => (
                <Text key={label + index} style={[styles.headCell, index === 3 && styles.cellWide]}>
                  {label}
                </Text>
              ))}
            </View>
            {shown.map((reservation) => (
              <View key={reservation.id} style={styles.tableRow}>
                <View style={styles.cell}>
                  <Text style={styles.strong}>{formatLongDay(dayOf(reservation.debut))}</Text>
                  {dayOf(reservation.debut) === today() && <Text style={styles.small}>Aujourd'hui</Text>}
                </View>
                <View style={styles.cell}>
                  <Text style={styles.text}>{reservation.activite}</Text>
                  {reservation.seanceAnnulee && <Tag label="Annulée par le centre" tone="neutral" />}
                </View>
                <View style={styles.cell}>
                  <Text style={styles.text}>
                    {formatTime(reservation.debut)} à {formatTime(reservation.fin)}
                  </Text>
                </View>
                <View style={[styles.cell, styles.cellWide]}>{tab === 'coming' && cancelArea(reservation)}</View>
              </View>
            ))}
          </View>
        ) : (
          <View>
            {shown.map((reservation) => (
              <View key={reservation.id} style={[styles.item, tab === 'past' && styles.itemPast]}>
                <View style={styles.dayBox}>
                  <Text style={styles.dayName}>{formatWeekday(dayOf(reservation.debut))}</Text>
                  <Text style={styles.dayNumber}>{formatDayNumber(dayOf(reservation.debut))}</Text>
                </View>
                <View style={styles.itemText}>
                  <Text style={styles.itemTitle}>{reservation.activite}</Text>
                  <Text style={styles.text}>
                    {dayOf(reservation.debut) === today() ? "Aujourd'hui · " : ''}
                    {formatTime(reservation.debut)} à {formatTime(reservation.fin)}
                  </Text>
                  {reservation.seanceAnnulee && <Tag label="Annulée par le centre" tone="neutral" />}
                  {tab === 'coming' && cancelArea(reservation)}
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function TabButton({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      role="tab"
      accessibilityState={{ selected }}
      onPress={onPress}
      // `hovered` only exists on web.
      style={(state) => [
        styles.tab,
        selected ? styles.tabSelected : (state.pressed || (state as { hovered?: boolean }).hovered === true) && styles.tabActive,
      ]}
    >
      <Text style={[styles.tabLabel, selected && styles.tabLabelSelected]}>{label}</Text>
    </Pressable>
  );
}

// UC07: free cancellation until the deadline, with a confirmation; after it, the front desk decides.
function CancelArea({
  reservation,
  confirming,
  busy,
  onAsk,
  onConfirm,
  onKeep,
}: {
  reservation: Reservation;
  confirming: boolean;
  busy: boolean;
  onAsk: () => void;
  onConfirm: () => void;
  onKeep: () => void;
}) {
  if (reservation.seanceAnnulee) return null;

  if (new Date(reservation.limiteAnnulation) <= new Date()) {
    return (
      <Text style={styles.small}>
        Délai d'annulation dépassé. Un empêchement ? Appelez l'accueil au{' '}
        <Text role="link" style={styles.phone} onPress={() => Linking.openURL('tel:+3223553324')}>
          {PHONE}
        </Text>
        .
      </Text>
    );
  }

  if (confirming) {
    return (
      <View style={styles.confirm}>
        <Text style={styles.text}>Annuler cette séance ? Elle revient sur votre carte.</Text>
        <View style={styles.confirmActions}>
          <View style={styles.confirmButton}>
            <Button label="Oui, annuler" variant="secondary" loading={busy} onPress={onConfirm} />
          </View>
          <LinkButton label="Garder ma place" onPress={onKeep} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.cancel}>
      <Text style={styles.small}>Annulation gratuite jusqu'au {formatDeadline(reservation.limiteAnnulation)}</Text>
      <LinkButton label="Annuler la réservation" onPress={onAsk} />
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
  top: {
    gap: space.l,
  },
  topWide: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  tabs: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    borderWidth: sizes.border,
    borderColor: colors.primary,
  },
  tab: {
    height: sizes.touch,
    justifyContent: 'center',
    paddingHorizontal: space.xl,
  },
  tabSelected: {
    backgroundColor: colors.primary,
  },
  tabActive: {
    backgroundColor: colors.surfaceAlt,
  },
  tabLabel: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
  },
  tabLabelSelected: {
    fontFamily: fonts.bold,
    color: colors.surface,
  },
  message: {
    padding: space.l,
    backgroundColor: colors.surfaceAlt,
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.primary,
  },
  messageError: {
    color: colors.error,
  },
  empty: {
    gap: space.l,
  },
  inlineButton: {
    width: 260,
    maxWidth: '100%',
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.error,
  },
  table: {
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  tableHead: {
    backgroundColor: colors.surfaceAlt,
  },
  headCell: {
    flex: 1,
    paddingVertical: space.m,
    paddingHorizontal: space.l,
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  cell: {
    flex: 1,
    gap: space.xs,
    justifyContent: 'center',
    paddingVertical: space.m,
    paddingHorizontal: space.l,
  },
  cellWide: {
    flex: 1.6,
  },
  strong: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.text,
  },
  text: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.text,
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 20,
    color: colors.muted,
  },
  phone: {
    fontFamily: fonts.semibold,
    color: colors.primary,
    textDecorationLine: 'underline',
  },
  item: {
    flexDirection: 'row',
    gap: space.m,
    paddingVertical: space.l,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  itemPast: {
    opacity: 0.7,
  },
  dayBox: {
    width: 56,
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: space.s,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  dayName: {
    fontFamily: fonts.bold,
    fontSize: 11,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  dayNumber: {
    fontFamily: fonts.extrabold,
    fontSize: 22,
    color: colors.primary,
  },
  itemText: {
    flex: 1,
    gap: space.xs,
  },
  itemTitle: {
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.text,
  },
  cancel: {
    gap: 0,
  },
  confirm: {
    gap: space.s,
    padding: space.m,
    backgroundColor: colors.surfaceAlt,
  },
  confirmActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.l,
  },
  confirmButton: {
    width: 170,
  },
});
