import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { useAuth } from '../../auth/AuthProvider';
import { ActivityPicker } from '../../components/ActivityPicker';
import { CartButtonSpacer } from '../../components/CartButton';
import { DayPicker } from '../../components/DayPicker';
import { isActive } from '../../components/isActive';
import { LinkButton } from '../../components/LinkButton';
import { Paragraph } from '../../components/Paragraph';
import { placesLabel, SeanceStatus } from '../../components/SeanceStatus';
import { Title } from '../../components/Title';
import { colors, fonts, space } from '../../theme';
import { addDays, Day, dayOf, formatLongDay, formatTime, today } from '../../utils/dates';

type PlanningSeance = {
  id: number;
  activite: string;
  debut: string;
  fin: string;
  capacite: number;
  placesLibres: number;
  annulee: boolean;
  reservee: boolean;
};

type Planning = {
  debut: Day;
  fin: Day;
  precedent: Day | null;
  suivant: Day | null;
  activites: string[];
  seances: PlanningSeance[];
};

type Reservation = { seanceId: number; activite: string; debut: string; seanceAnnulee: boolean };
type Card = { activite: string; statut: string };

// The phone version of the planning (UC01, entry of UC06): the next booked session first, then one line per session.
export default function PlanningScreen() {
  const router = useRouter();
  const { status, roles } = useAuth();
  const signedIn = status === 'signedIn';
  const client = signedIn && roles.includes('client');
  const [start, setStart] = useState<Day>(today());
  const [day, setDay] = useState<Day>(today());
  const [activity, setActivity] = useState<string | null>(null);
  const [planning, setPlanning] = useState<Planning>();
  const [next, setNext] = useState<Reservation>();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  // Once the client picks an activity, their card no longer chooses it for them.
  const picked = useRef(false);

  // Reloaded each time the screen comes back: places change, and the client may return from a booking.
  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      const { signal } = controller;
      const planningLoad = api<Planning>(`/planning?du=${start}`, { signal }).then(
        (data) => {
          setPlanning(data);
          setError(undefined);
        },
        (failure: ApiError) => {
          if (!signal.aborted) setError(failure.message);
        },
      );
      if (!client) setNext(undefined);
      const clientLoad = client
        ? Promise.all([api<Reservation[]>('/reservations', { signal }), api<Card[]>('/abonnements', { signal })]).then(
            ([reservations, cards]) => {
              const now = new Date();
              setNext(reservations.find((item) => !item.seanceAnnulee && new Date(item.debut) > now));
              // A client with a card for one activity sees that one first; with several, all of them.
              const activities = [...new Set(cards.filter((card) => card.statut === 'actif').map((card) => card.activite))];
              if (!picked.current && activities.length === 1) setActivity(activities[0]);
            },
            // The planning stays usable without these two extras.
            () => undefined,
          )
        : Promise.resolve();
      Promise.all([planningLoad, clientLoad]).finally(() => {
        if (!signal.aborted) setRefreshing(false);
      });
      return () => controller.abort();
    }, [start, client, attempt]),
  );

  const refresh = () => {
    setRefreshing(true);
    setAttempt((count) => count + 1);
  };
  const choose = (value: string | null) => {
    picked.current = true;
    setActivity(value);
  };

  const seances = planning?.seances ?? [];
  const shown = seances.filter((seance) => activity === null || seance.activite === activity);
  const onDay = (list: PlanningSeance[], date: Day) => list.filter((seance) => dayOf(seance.debut) === date);
  const days = planning === undefined ? [] : Array.from({ length: 7 }, (_, index) => addDays(planning.debut, index));
  const closed = (date: Day) => onDay(seances, date).length === 0;
  // Today may have no lessons (Sunday): start on the next open day.
  const selected = days.includes(day) && !closed(day) ? day : (days.find((date) => !closed(date)) ?? day);
  const goTo = (date: Day) => {
    setStart(date);
    setDay(date);
  };

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.page}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
    >
      <Title>Planning</Title>

      {next !== undefined && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Votre prochaine séance : ${next.activite}, ${formatLongDay(dayOf(next.debut))} à ${formatTime(next.debut)}`}
          onPress={() => router.push(`/seance/${next.seanceId}`)}
          style={(state) => [styles.next, isActive(state) && styles.nextActive]}
        >
          <Text style={styles.nextLabel}>Votre prochaine séance</Text>
          <Text style={styles.nextWhat}>
            {formatLongDay(dayOf(next.debut))} · {formatTime(next.debut)} · {next.activite}
          </Text>
        </Pressable>
      )}

      <View style={styles.filter}>
        <ActivityPicker activities={planning?.activites ?? []} value={activity} onChange={choose} />
      </View>

      {error !== undefined && planning === undefined ? (
        <View style={styles.message}>
          <Text role="alert" style={styles.error}>
            {error}
          </Text>
          <LinkButton label="Réessayer" onPress={() => setAttempt((count) => count + 1)} />
        </View>
      ) : planning === undefined ? (
        <Paragraph>Chargement du planning…</Paragraph>
      ) : (
        <>
          <DayPicker
            range={planning}
            seances={seances}
            shown={shown}
            selected={selected}
            showCount={false}
            onSelect={setDay}
            onRange={goTo}
          />

          {!signedIn && <Paragraph>Connectez-vous pour réserver une séance.</Paragraph>}
          {onDay(shown, selected).length === 0 ? (
            <Paragraph>
              {closed(selected) ? 'Pas de cours ces jours-là.' : `Pas de cours ${activity} ce jour-là. Choisissez un autre jour.`}
            </Paragraph>
          ) : (
            <View style={styles.list}>
              {onDay(shown, selected).map((seance) => (
                <SeanceRow
                  key={seance.id}
                  seance={seance}
                  signedIn={signedIn}
                  onPress={() => router.push(signedIn ? `/seance/${seance.id}` : '/login')}
                />
              ))}
            </View>
          )}
        </>
      )}

      <Text style={styles.note}>
        Horaires de Bruxelles. Pas d'adresse email ? L'accueil réserve pour vous au{' '}
        <Text role="link" style={styles.phone} onPress={() => Linking.openURL('tel:+3223553324')}>
          02 355 33 24
        </Text>
        .
      </Text>
      <CartButtonSpacer />
    </ScrollView>
  );
}

// One session on one line, separated by a rule: start time, activity and places, then its status.
function SeanceRow({ seance, signedIn, onPress }: { seance: PlanningSeance; signedIn: boolean; onPress: () => void }) {
  const open = !seance.annulee && new Date(seance.debut) > new Date();
  const minutes = Math.round((new Date(seance.fin).getTime() - new Date(seance.debut).getTime()) / 60000);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${seance.activite}, ${formatTime(seance.debut)}, ${minutes} minutes`}
      disabled={!open}
      onPress={onPress}
      style={(state) => [styles.row, open && isActive(state) && styles.rowActive]}
    >
      <Text style={[styles.time, !open && styles.closed]}>{formatTime(seance.debut)}</Text>
      <View style={styles.rowText}>
        <Text style={[styles.activity, !open && styles.closed]}>{seance.activite}</Text>
        <Text style={styles.detail}>
          {minutes} min
          {open && signedIn && ` · ${placesLabel(seance.placesLibres, seance.capacite)}`}
        </Text>
        <SeanceStatus seance={seance} />
      </View>
      {open && <Text style={styles.chevron}>›</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  page: {
    gap: space.xl,
    paddingHorizontal: space.xl,
    paddingTop: space.xl,
  },
  next: {
    gap: space.xs,
    padding: space.l,
    backgroundColor: colors.primary,
  },
  nextActive: {
    backgroundColor: colors.primaryDark,
  },
  nextLabel: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.accent,
  },
  nextWhat: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    color: colors.surface,
  },
  // Above the days so the open activity list covers them.
  filter: {
    zIndex: 1,
  },
  message: {
    gap: space.m,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.error,
  },
  list: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.m,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowActive: {
    backgroundColor: colors.surfaceAlt,
  },
  time: {
    width: 64,
    fontFamily: fonts.extrabold,
    fontSize: 20,
    color: colors.primary,
  },
  rowText: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 2,
  },
  activity: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    color: colors.text,
  },
  detail: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  closed: {
    color: colors.muted,
  },
  chevron: {
    fontFamily: fonts.semibold,
    fontSize: 22,
    color: colors.muted,
  },
  note: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 21,
    color: colors.muted,
  },
  phone: {
    fontFamily: fonts.semibold,
    color: colors.primary,
    textDecorationLine: 'underline',
  },
});
