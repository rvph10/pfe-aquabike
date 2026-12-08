import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { cancelledIds, useSeanceAlerts, WaitingEntry } from '../../../alerts/SeanceAlerts';
import { agendaUrl, api, ApiError } from '../../../api/client';
import { AppHeader } from '../../../components/AppHeader';
import { Button } from '../../../components/Button';
import { CancelTag } from '../../../components/CancelTag';
import { CartButtonSpacer } from '../../../components/CartButton';
import { LinkButton } from '../../../components/LinkButton';
import { Paragraph } from '../../../components/Paragraph';
import { SeanceDialog } from '../../../components/SeanceDialog';
import { SectionTitle } from '../../../components/SectionTitle';
import { Tag } from '../../../components/Tag';
import { Title } from '../../../components/Title';
import { colors, fonts, sizes, space } from '../../../theme';
import { dayOf, formatDayNumber, formatDeadline, formatLongDay, formatTime, formatWeekday, today } from '../../../utils/dates';

const WIDE = 900;
// Non-breaking spaces: the number must not be split across two lines.
const PHONE = '02\u00a0355\u00a033\u00a024';
const MAX_WIDTH = 1200;

// Table columns sized to their longest content: "Mercredi 30 décembre", "Aquagym senior", "Ajouter à mon agenda", "Délai dépassé".
const COLUMNS = [220, 200, 200, 190].map((width) => ({ flexGrow: 0, flexShrink: 1, flexBasis: width }));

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

// C4 (UC07, UC08): the client's bookings, and cancelling one before its deadline,
// then the waiting lists they are on, where a place offered is taken or refused.
export default function MyReservationsScreen() {
  const router = useRouter();
  const { refresh, markSeen } = useSeanceAlerts();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const [reservations, setReservations] = useState<Reservation[]>();
  const [loadError, setLoadError] = useState<string>();
  const [tab, setTab] = useState<Tab>('coming');
  const [confirming, setConfirming] = useState<Reservation>();
  const [cancelling, setCancelling] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean }>();
  const [attempt, setAttempt] = useState(0);
  const [waiting, setWaiting] = useState<WaitingEntry[]>([]);
  const [taking, setTaking] = useState<number>();
  const [leaving, setLeaving] = useState<WaitingEntry>();
  const [leaveBusy, setLeaveBusy] = useState(false);

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      Promise.all([
        api<Reservation[]>('/reservations', { signal: controller.signal }),
        api<WaitingEntry[]>('/liste-attente', { signal: controller.signal }),
      ]).then(
        ([data, lists]) => {
          setReservations(data);
          setWaiting(lists);
          setLoadError(undefined);
          // Shown on this page: the cancellations no longer count in the tab's badge.
          markSeen(cancelledIds(data));
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setLoadError(failure.message);
        },
      );
      return () => controller.abort();
    }, [attempt, markSeen]),
  );

  const reload = () => {
    setAttempt((count) => count + 1);
    refresh();
  };

  const take = async (entry: WaitingEntry) => {
    setMessage(undefined);
    setTaking(entry.seanceId);
    try {
      await api(`/seances/${entry.seanceId}/liste-attente/confirmer`, { method: 'POST' });
      setMessage({ text: `Place réservée : ${entry.activite}, ${formatLongDay(dayOf(entry.debut)).toLowerCase()} à ${formatTime(entry.debut)}.`, error: false });
    } catch (failure) {
      setMessage({ text: (failure as ApiError).message, error: true });
    } finally {
      setTaking(undefined);
      reload();
    }
  };

  const leave = async (entry: WaitingEntry) => {
    setLeaveBusy(true);
    try {
      await api(`/seances/${entry.seanceId}/liste-attente`, { method: 'DELETE' });
      setMessage({
        text: entry.statut === 'place_proposee' ? 'Place refusée : elle est proposée à la personne suivante.' : "Vous avez quitté la liste d'attente.",
        error: false,
      });
      setLeaving(undefined);
      reload();
    } catch (failure) {
      setMessage({ text: (failure as ApiError).message, error: true });
    } finally {
      setLeaveBusy(false);
    }
  };

  const cancel = async (reservation: Reservation) => {
    setCancelling(true);
    try {
      await api(`/reservations/${reservation.id}`, { method: 'DELETE' });
      setMessage({ text: `Réservation annulée. La séance revient sur votre carte ${reservation.activite}.`, error: false });
      setConfirming(undefined);
      reload();
    } catch (failure) {
      setMessage({ text: (failure as ApiError).message, error: true });
    } finally {
      setCancelling(false);
    }
  };

  const now = new Date();
  const coming = reservations?.filter((reservation) => new Date(reservation.fin) > now) ?? [];
  const past = (reservations?.filter((reservation) => new Date(reservation.fin) <= now) ?? []).reverse();
  const shown = tab === 'coming' ? coming : past;
  const labels = ['Date', 'Activité', 'Horaire', ...(tab === 'coming' ? ['Annulation', 'Délai'] : [])];
  const offers = waiting.filter((entry) => entry.statut === 'place_proposee');
  const queued = waiting.filter((entry) => entry.statut === 'en_attente');
  const waitingItem = (entry: WaitingEntry) => (
    <WaitingItem
      key={entry.seanceId}
      entry={entry}
      busy={taking === entry.seanceId}
      onTake={() => take(entry)}
      onLeave={() => {
        setMessage(undefined);
        setLeaving(entry);
      }}
    />
  );
  const column = (index: number) => (index === labels.length - 1 ? styles.colFill : COLUMNS[index]);

  const cancelArea = (reservation: Reservation) => (
    <CancelArea
      reservation={reservation}
      onAsk={() => {
        setMessage(undefined);
        setConfirming(reservation);
      }}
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

        {message !== undefined && !message.error && (
          <Text role="alert" style={styles.message}>
            {message.text}
          </Text>
        )}
        {message?.error === true && confirming === undefined && leaving === undefined && (
          <Text role="alert" style={styles.error}>
            {message.text}
          </Text>
        )}

        {tab === 'coming' && offers.length > 0 && (
          <View style={styles.offerBox}>
            <Tag label={offers.length === 1 ? 'Place à confirmer' : `${offers.length} places à confirmer`} />
            {offers.map(waitingItem)}
            <Text style={styles.small}>Sans réponse avant l'heure indiquée, la place est proposée à la personne suivante.</Text>
          </View>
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
          tab === 'coming' && waiting.length > 0 ? null : (
            <View style={styles.empty}>
              <Paragraph>{tab === 'coming' ? "Vous n'avez pas de réservation à venir." : "Vous n'avez pas encore de séance passée."}</Paragraph>
              {tab === 'coming' && (
                <View style={styles.inlineButton}>
                  <Button label="Voir le planning" onPress={() => router.push('/planning')} />
                </View>
              )}
            </View>
          )
        ) : wide ? (
          <View style={styles.table}>
            <View style={[styles.tableRow, styles.tableHead]}>
              {labels.map((label, index) => (
                <Text key={label} style={[styles.headCell, column(index)]}>
                  {label}
                </Text>
              ))}
            </View>
            {shown.map((reservation) => (
              <View key={reservation.id} style={styles.tableRow}>
                <View style={[styles.cell, column(0)]}>
                  <Text style={styles.strong}>{formatLongDay(dayOf(reservation.debut))}</Text>
                  {dayOf(reservation.debut) === today() && <Text style={styles.small}>Aujourd'hui</Text>}
                </View>
                <View style={[styles.cell, column(1)]}>
                  <Tag label={reservation.activite} tone="soft" />
                  {reservation.seanceAnnulee && <Tag label="Annulée par le centre" tone="neutral" />}
                </View>
                <View style={[styles.cell, column(2)]}>
                  <Text style={styles.text}>
                    {formatTime(reservation.debut)} à {formatTime(reservation.fin)}
                  </Text>
                  {tab === 'coming' && <AgendaLink reservation={reservation} />}
                </View>
                {tab === 'coming' && (
                  <>
                    <View style={[styles.cell, column(3)]}>{cancelArea(reservation)}</View>
                    <View style={[styles.cell, column(4)]}>
                      <CancelDeadline reservation={reservation} />
                    </View>
                  </>
                )}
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
                  <Tag label={reservation.activite} tone="soft" />
                  <Text style={styles.text}>
                    {dayOf(reservation.debut) === today() ? "Aujourd'hui · " : ''}
                    {formatTime(reservation.debut)} à {formatTime(reservation.fin)}
                  </Text>
                  {reservation.seanceAnnulee && <Tag label="Annulée par le centre" tone="neutral" />}
                  {tab === 'coming' && (
                    <>
                      {cancelArea(reservation)}
                      <CancelDeadline reservation={reservation} />
                      <AgendaLink reservation={reservation} />
                    </>
                  )}
                </View>
              </View>
            ))}
          </View>
        )}
        {reservations !== undefined && tab === 'coming' && queued.length > 0 && (
          <View style={styles.waiting}>
            <SectionTitle>{`Liste d'attente · ${queued.length}`}</SectionTitle>
            <View>{queued.map(waitingItem)}</View>
            <Text style={styles.small}>Si une place se libère, nous vous prévenons par email et elle vous est gardée quelques heures.</Text>
          </View>
        )}
        <CartButtonSpacer />
      </ScrollView>

      {confirming !== undefined && (
        <SeanceDialog
          tag="Annulation"
          title={'Annuler cette séance ?'}
          confirmLabel="Oui, annuler"
          activite={confirming.activite}
          debut={confirming.debut}
          fin={confirming.fin}
          note={`La séance revient sur votre carte ${confirming.activite}.`}
          keepLabel="Garder ma place"
          busy={cancelling}
          error={message?.error ? message.text : undefined}
          onConfirm={() => cancel(confirming)}
          onClose={() => {
            setConfirming(undefined);
            setMessage(undefined);
          }}
        />
      )}

      {leaving !== undefined && (
        <SeanceDialog
          tag="Liste d'attente"
          title={leaving.statut === 'place_proposee' ? 'Refuser cette place ?' : "Quitter la liste d'attente ?"}
          confirmLabel={leaving.statut === 'place_proposee' ? 'Oui, refuser' : 'Oui, quitter'}
          activite={leaving.activite}
          debut={leaving.debut}
          fin={leaving.fin}
          note={
            leaving.statut === 'place_proposee'
              ? 'La place est proposée à la personne suivante sur la liste.'
              : 'Vous ne serez plus prévenu si une place se libère.'
          }
          keepLabel={leaving.statut === 'place_proposee' ? 'Garder la place' : 'Rester sur la liste'}
          busy={leaveBusy}
          error={message?.error ? message.text : undefined}
          onConfirm={() => leave(leaving)}
          onClose={() => {
            setLeaving(undefined);
            setMessage(undefined);
          }}
        />
      )}
    </View>
  );
}

// A session the client waits for: their place in the list, or the place offered and the time to answer by.
function WaitingItem({ entry, busy, onTake, onLeave }: { entry: WaitingEntry; busy: boolean; onTake: () => void; onLeave: () => void }) {
  const day = dayOf(entry.debut);
  const offered = entry.statut === 'place_proposee';
  return (
    <View style={styles.item}>
      <View style={styles.dayBox}>
        <Text style={styles.dayName}>{formatWeekday(day)}</Text>
        <Text style={styles.dayNumber}>{formatDayNumber(day)}</Text>
      </View>
      <View style={styles.itemText}>
        <Tag label={entry.activite} tone="soft" />
        <Text style={styles.text}>
          {formatLongDay(day)} · {formatTime(entry.debut)} à {formatTime(entry.fin)}
        </Text>
        <Text style={offered ? styles.offered : styles.position}>
          {offered && entry.expireLe !== null
            ? `Répondez avant le ${formatDeadline(entry.expireLe)}`
            : `${ordinal(entry.position ?? 1)} sur la liste`}
        </Text>
        {offered && (
          <View style={styles.inlineButton}>
            <Button label="Prendre la place" loading={busy} onPress={onTake} />
          </View>
        )}
        <LinkButton label={offered ? 'Refuser la place' : 'Quitter la liste'} onPress={onLeave} />
      </View>
    </View>
  );
}

function TabButton({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      role="tab"
      aria-selected={selected}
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
function canCancel(reservation: Reservation): boolean {
  return !reservation.seanceAnnulee && new Date(reservation.limiteAnnulation) > new Date();
}

function CancelArea({ reservation, onAsk }: { reservation: Reservation; onAsk: () => void }) {
  if (reservation.seanceAnnulee) return null;
  if (!canCancel(reservation)) return <Tag label="Délai dépassé" tone="neutral" />;

  return <CancelTag onPress={onAsk} />;
}

function AgendaLink({ reservation }: { reservation: Reservation }) {
  if (reservation.seanceAnnulee) return null;
  return <LinkButton label="Ajouter à mon agenda" onPress={() => Linking.openURL(agendaUrl(reservation.seanceId))} />;
}

// After the deadline the client still needs to know who to call.
function CancelDeadline({ reservation }: { reservation: Reservation }) {
  if (reservation.seanceAnnulee) return null;
  if (!canCancel(reservation)) {
    return (
      <Text style={styles.small}>
        Un empêchement ? Appelez l'accueil au{' '}
        <Text role="link" style={styles.phone} onPress={() => Linking.openURL('tel:+3223553324')}>
          {PHONE}
        </Text>
        .
      </Text>
    );
  }
  return <Text style={styles.small}>Jusqu'à {formatDeadline(reservation.limiteAnnulation)}</Text>;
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
    backgroundColor: colors.primary,
  },
  headCell: {
    paddingVertical: space.m,
    paddingHorizontal: space.l,
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: colors.surface,
  },
  cell: {
    gap: space.xs,
    justifyContent: 'center',
    paddingVertical: space.m,
    paddingHorizontal: space.l,
  },
  // The last column takes the space left; on a narrow screen every column shrinks a little.
  colFill: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 240,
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
  waiting: {
    gap: space.s,
  },
  // The only framed block of the page: a place offered expires, it must not be missed.
  offerBox: {
    gap: space.s,
    padding: space.xl,
    borderWidth: sizes.border,
    borderColor: colors.primary,
  },
  position: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
  },
  offered: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    lineHeight: 20,
    color: colors.error,
  },
});
