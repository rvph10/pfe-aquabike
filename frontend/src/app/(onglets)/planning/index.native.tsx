import { useFocusEffect, useRouter } from 'expo-router';
import { Fragment, useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { api, ApiError } from '../../../api/client';
import { useAuth } from '../../../auth/AuthProvider';
import { Button } from '../../../components/Button';
import { isActive } from '../../../components/isActive';
import { EmptyState } from '../../../components/EmptyState';
import { LinkButton } from '../../../components/LinkButton';
import { missingLabel } from '../../../components/SeanceStatus';
import { Tag } from '../../../components/Tag';
import { colors, fonts, radius, space } from '../../../theme';
import { addDays, Day, dayOf, formatDayNumber, formatLongDay, formatMonth, formatTime, formatWeekday, today } from '../../../utils/dates';

type PlanningSeance = {
  id: number;
  activite: string;
  debut: string;
  fin: string;
  capacite: number;
  placesLibres: number;
  annulee: boolean;
  reservee: boolean;
  manquants: number | null;
};

type Planning = {
  debut: Day;
  fin: Day;
  precedent: Day | null;
  suivant: Day | null;
  activites: string[];
  seances: PlanningSeance[];
};

type Reservation = {
  seanceId: number;
  activite: string;
  debut: string;
  seanceAnnulee: boolean;
};
type Card = { activite: string; statut: string };

const FEW_PLACES = 3;
// The last day shows only half: it tells the strip scrolls, as there is no scroll bar.
const DAYS_IN_VIEW = 5.5;
// Holds "10h45" on one line; grows with the phone's text size so the rows stay aligned.
const TIME_WIDTH = 64;
// How close to the end of the days the next week starts loading.
const LOAD_AHEAD = 120;

// The phone version of the planning (UC01, entry of UC06): the next booked session, the activities, a strip
// of days that loads the following weeks as it scrolls, then the sessions of the chosen day.
export default function PlanningScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const dayWidth = (width - space.xl - Math.floor(DAYS_IN_VIEW) * space.s) / DAYS_IN_VIEW;
  const { status, roles } = useAuth();
  const signedIn = status === 'signedIn';
  const client = signedIn && roles.includes('client');
  const [starts, setStarts] = useState<Day[]>([today()]);
  const [weeks, setWeeks] = useState<Planning[]>();
  const [day, setDay] = useState<Day>(today());
  const [activity, setActivity] = useState<string | null>(null);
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
      // The first week always starts today: the app may have stayed open since an earlier day.
      const requested = [today(), ...starts.slice(1)];
      const planningLoad = Promise.all(requested.map((start) => api<Planning>(`/planning?du=${start}`, { signal }))).then(
        (data) => {
          setWeeks(data);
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
    }, [starts, client, attempt]),
  );

  const refresh = () => {
    setRefreshing(true);
    setAttempt((count) => count + 1);
  };
  const choose = (value: string | null) => {
    picked.current = true;
    setActivity(value);
  };
  const loadNextWeek = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    // A week that failed to load is asked again from the error message, not on every scroll.
    if (error !== undefined) return;
    const following = weeks?.at(-1)?.suivant;
    const nearEnd = nativeEvent.contentOffset.x + nativeEvent.layoutMeasurement.width >= nativeEvent.contentSize.width - LOAD_AHEAD;
    if (nearEnd && following != null && !starts.includes(following)) setStarts([...starts, following]);
  };

  // Weeks asked before midnight can overlap the first one: a day or a session is kept once.
  const seances = [...new Map((weeks?.flatMap((week) => week.seances) ?? []).map((seance) => [seance.id, seance])).values()];
  const activities = [...new Set(weeks?.flatMap((week) => week.activites) ?? [])];
  const days = [...new Set(weeks?.flatMap((week) => daysBetween(week.debut, week.fin)) ?? [])];
  const onDay = (date: Day) => seances.filter((seance) => dayOf(seance.debut) === date);
  const closed = (date: Day) => onDay(date).length === 0;
  // Today may have no lessons (Sunday): start on the next open day.
  const selected = days.includes(day) && !closed(day) ? day : (days.find((date) => !closed(date)) ?? day);
  const shown = onDay(selected).filter((seance) => activity === null || seance.activite === activity);

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.page}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
    >
      {next !== undefined && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Votre prochaine séance : ${next.activite}, ${formatLongDay(dayOf(next.debut))} à ${formatTime(next.debut)}`}
          onPress={() => router.push(`/seance/${next.seanceId}`)}
          style={(state) => [styles.next, isActive(state) && styles.nextActive]}
        >
          <Text style={styles.nextLabel}>Votre prochaine séance</Text>
          <Text style={styles.nextWhat} numberOfLines={2}>
            {next.activite}
          </Text>
          <Text style={styles.nextWhen}>
            {formatLongDay(dayOf(next.debut))} à {formatTime(next.debut)}
          </Text>
        </Pressable>
      )}

      {error !== undefined && weeks === undefined ? (
        <EmptyState picture="offline" title="Planning indisponible" text={error}>
          <Button label="Réessayer" variant="secondary" onPress={() => setAttempt((count) => count + 1)} />
        </EmptyState>
      ) : weeks === undefined ? (
        <ActivityIndicator color={colors.primary} style={styles.loading} />
      ) : (
        <>
          {error !== undefined && (
            <View style={styles.failure}>
              <Text role="alert" style={styles.failureText}>
                {error}
              </Text>
              <LinkButton label="Réessayer" onPress={() => setAttempt((count) => count + 1)} />
            </View>
          )}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.strip}>
            {[null, ...activities].map((name) => {
              const isSelected = name === activity;
              return (
                <Pressable
                  key={name ?? 'toutes'}
                  accessibilityRole="button"
                  aria-selected={isSelected}
                  onPress={() => choose(name)}
                  style={(state) => [styles.chip, isSelected ? styles.chipSelected : isActive(state) && styles.chipActive]}
                >
                  <Text style={[styles.chipLabel, isSelected && styles.chipLabelSelected]}>{name ?? 'Toutes'}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            onScroll={loadNextWeek}
            scrollEventThrottle={100}
            style={styles.bleed}
            contentContainerStyle={styles.strip}
          >
            {days.map((date) => {
              const isClosed = closed(date);
              const isSelected = date === selected;
              return (
                <Fragment key={date}>
                  {date.endsWith('-01') && date !== days[0] && <Text style={styles.month}>{formatMonth(date)}</Text>}
                  <Pressable
                    accessibilityRole="button"
                    aria-selected={isSelected}
                    aria-disabled={isClosed}
                    accessibilityLabel={`${formatLongDay(date)}${isClosed ? ', fermé' : ''}`}
                    disabled={isClosed}
                    onPress={() => setDay(date)}
                    style={(state) => [styles.day, { width: dayWidth }, isSelected ? styles.daySelected : !isClosed && isActive(state) && styles.dayActive]}
                  >
                    <Text style={[styles.dayName, isClosed && styles.dayClosed, isSelected && styles.dayTextSelected]}>
                      {formatWeekday(date)}
                    </Text>
                    <Text style={[styles.dayNumber, isClosed && styles.dayClosed, isSelected && styles.dayTextSelected]}>
                      {formatDayNumber(date)}
                    </Text>
                  </Pressable>
                </Fragment>
              );
            })}
          </ScrollView>

          <View>
            <Text role="heading" style={styles.dayTitle}>
              {formatLongDay(selected)}
            </Text>
            {shown.length === 0 ? (
              <EmptyState
                picture="rest"
                title={closed(selected) ? 'Pas de cours ce jour-là' : `Pas de cours ${activity} ce jour-là`}
                text="Choisissez un autre jour dans la bande ci-dessus."
              />
            ) : (
              shown.map((seance) => <SeanceRow key={seance.id} seance={seance} onPress={() => router.push(`/seance/${seance.id}`)} />)
            )}
          </View>
        </>
      )}
    </ScrollView>
  );
}

function daysBetween(from: Day, to: Day): Day[] {
  const days: Day[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) days.push(date);
  return days;
}

// One session: start and end times, the activity, then its places in words. A booking gets a tag, and so does a small
// class that still needs clients.
function SeanceRow({ seance, onPress }: { seance: PlanningSeance; onPress: () => void }) {
  const { fontScale } = useWindowDimensions();
  const open = !seance.annulee && new Date(seance.debut) > new Date();
  const minutes = Math.round((new Date(seance.fin).getTime() - new Date(seance.debut).getTime()) / 60000);
  const few = open && seance.placesLibres > 0 && seance.placesLibres <= FEW_PLACES;
  const places = seance.annulee
    ? 'Annulée'
    : !open
      ? 'Terminée'
      : seance.placesLibres <= 0
        ? 'Complet'
        : few
          ? `Plus que ${seance.placesLibres} ${seance.placesLibres === 1 ? 'place' : 'places'}`
          : `${seance.placesLibres} places libres`;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${seance.activite}, ${formatTime(seance.debut)}, ${minutes} minutes, ${seance.reservee ? 'réservée' : places}`}
      disabled={!open}
      onPress={onPress}
      style={(state) => [styles.row, open && isActive(state) && styles.rowActive]}
    >
      <View style={{ width: TIME_WIDTH * fontScale }}>
        <Text style={[styles.time, !open && styles.muted]}>{formatTime(seance.debut)}</Text>
        <Text style={styles.end}>{formatTime(seance.fin)}</Text>
      </View>
      <View style={styles.rowText}>
        <Text style={[styles.activity, !open && styles.muted]} numberOfLines={2}>
          {seance.activite}
        </Text>
        <Text style={[styles.detail, few && styles.detailFew]} numberOfLines={2}>
          {minutes} min · {places}
        </Text>
        {open && seance.manquants !== null && <Text style={[styles.detail, styles.detailFew]}>{missingLabel(seance.manquants)}</Text>}
      </View>
      {seance.reservee && open && <Tag label="Réservée" tone="success" />}
      {open && <Text style={styles.chevron}>›</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  failure: {
    alignItems: 'flex-start',
    gap: space.xs,
  },
  failureText: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.error,
  },
  loading: {
    paddingVertical: space.xxl,
  },
  root: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  page: {
    gap: space.l,
    paddingHorizontal: space.xl,
    paddingTop: space.s,
  },
  next: {
    gap: 2,
    padding: space.l,
    borderRadius: radius.l,
    backgroundColor: colors.primary,
  },
  nextActive: {
    backgroundColor: colors.primaryDark,
  },
  nextLabel: {
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.accent,
  },
  nextWhat: {
    fontFamily: fonts.extrabold,
    fontSize: 20,
    color: colors.surface,
  },
  nextWhen: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.surface,
  },
  // The strips scroll from one edge of the screen to the other.
  bleed: {
    marginHorizontal: -space.xl,
    flexGrow: 0,
  },
  strip: {
    gap: space.s,
    paddingHorizontal: space.xl,
  },
  chip: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderRadius: 20,
    backgroundColor: colors.surfaceAlt,
  },
  chipSelected: {
    backgroundColor: colors.primary,
  },
  chipActive: {
    backgroundColor: colors.border,
  },
  chipLabel: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
  },
  chipLabelSelected: {
    color: colors.surface,
  },
  day: {
    minHeight: 64,
    paddingVertical: space.xs,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: radius.m,
  },
  daySelected: {
    backgroundColor: colors.primary,
  },
  dayActive: {
    backgroundColor: colors.surfaceAlt,
  },
  dayName: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.muted,
  },
  dayNumber: {
    fontFamily: fonts.extrabold,
    fontSize: 20,
    color: colors.primary,
  },
  // Written in grey rather than faded: the text keeps its contrast.
  dayClosed: {
    fontFamily: fonts.regular,
    color: colors.muted,
  },
  dayTextSelected: {
    color: colors.surface,
  },
  month: {
    alignSelf: 'center',
    paddingHorizontal: space.xs,
    fontFamily: fonts.bold,
    fontSize: 13,
    color: colors.primary,
  },
  dayTitle: {
    paddingBottom: space.s,
    fontFamily: fonts.extrabold,
    fontSize: 17,
    color: colors.text,
  },
  row: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.m,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  rowActive: {
    backgroundColor: colors.surfaceAlt,
  },
  time: {
    fontFamily: fonts.extrabold,
    fontSize: 18,
    color: colors.primary,
  },
  end: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.muted,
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
    fontSize: 14,
    color: colors.muted,
  },
  detailFew: {
    fontFamily: fonts.semibold,
    color: colors.primary,
  },
  muted: {
    color: colors.muted,
  },
  chevron: {
    fontFamily: fonts.semibold,
    fontSize: 22,
    color: colors.muted,
  },
});
