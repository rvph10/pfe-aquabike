import { useFocusEffect, useRouter } from 'expo-router';
import { Fragment, useCallback, useRef, useState } from 'react';
import {
  Linking,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { api, ApiError } from '../../../api/client';
import { useAuth } from '../../../auth/AuthProvider';
import { CartButtonSpacer } from '../../../components/CartButton';
import { isActive } from '../../../components/isActive';
import { LinkButton } from '../../../components/LinkButton';
import { Paragraph } from '../../../components/Paragraph';
import { Tag } from '../../../components/Tag';
import { colors, fonts, sizes, space } from '../../../theme';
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
// How close to the end of the days the next week starts loading.
const LOAD_AHEAD = 120;

// The phone version of the planning (UC01, entry of UC06): the next booked session, the activities, a strip
// of days that loads the following weeks as it scrolls, then the sessions of the chosen day.
export default function PlanningScreen() {
  const router = useRouter();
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
      const planningLoad = Promise.all(starts.map((start) => api<Planning>(`/planning?du=${start}`, { signal }))).then(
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
    const following = weeks?.at(-1)?.suivant;
    const nearEnd = nativeEvent.contentOffset.x + nativeEvent.layoutMeasurement.width >= nativeEvent.contentSize.width - LOAD_AHEAD;
    if (nearEnd && following != null && !starts.includes(following)) setStarts([...starts, following]);
  };

  const seances = weeks?.flatMap((week) => week.seances) ?? [];
  const activities = [...new Set(weeks?.flatMap((week) => week.activites) ?? [])];
  const days = weeks?.flatMap((week) => daysBetween(week.debut, week.fin)) ?? [];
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
          <Text style={styles.nextWhat} numberOfLines={1}>
            {next.activite}
          </Text>
          <Text style={styles.nextWhen}>
            {formatLongDay(dayOf(next.debut))} à {formatTime(next.debut)}
          </Text>
        </Pressable>
      )}

      {error !== undefined && weeks === undefined ? (
        <View style={styles.message}>
          <Text role="alert" style={styles.error}>
            {error}
          </Text>
          <LinkButton label="Réessayer" onPress={() => setAttempt((count) => count + 1)} />
        </View>
      ) : weeks === undefined ? (
        <Paragraph>Chargement du planning…</Paragraph>
      ) : (
        <>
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
                    style={(state) => [styles.day, isSelected ? styles.daySelected : !isClosed && isActive(state) && styles.dayActive]}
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
              <Paragraph>{closed(selected) ? 'Pas de cours ce jour-là.' : `Pas de cours ${activity} ce jour-là.`}</Paragraph>
            ) : (
              shown.map((seance) => (
                <SeanceRow key={seance.id} seance={seance} onPress={() => router.push(signedIn ? `/seance/${seance.id}` : '/login')} />
              ))
            )}
          </View>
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

function daysBetween(from: Day, to: Day): Day[] {
  const days: Day[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) days.push(date);
  return days;
}

// One session: start and end times, the activity, then its places in words. Only a booking gets a tag.
function SeanceRow({ seance, onPress }: { seance: PlanningSeance; onPress: () => void }) {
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
      <View style={styles.times}>
        <Text style={[styles.time, !open && styles.muted]}>{formatTime(seance.debut)}</Text>
        <Text style={styles.end}>{formatTime(seance.fin)}</Text>
      </View>
      <View style={styles.rowText}>
        <Text style={[styles.activity, !open && styles.muted]} numberOfLines={1}>
          {seance.activite}
        </Text>
        <Text style={[styles.detail, few && styles.detailFew]} numberOfLines={1}>
          {minutes} min · {places}
        </Text>
      </View>
      {seance.reservee && open && <Tag label="Réservée" />}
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
    gap: space.l,
    paddingHorizontal: space.xl,
    paddingTop: space.s,
  },
  next: {
    gap: 2,
    padding: space.l,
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
    height: 40,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  chipSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  chipActive: {
    backgroundColor: colors.surfaceAlt,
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
    width: 52,
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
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
  message: {
    gap: space.m,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.error,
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
  times: {
    width: 56,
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
  note: {
    marginTop: space.s,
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
});
