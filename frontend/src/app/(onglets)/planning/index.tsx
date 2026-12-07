import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { api, ApiError } from '../../../api/client';
import { useAuth } from '../../../auth/AuthProvider';
import { ActivityPicker } from '../../../components/ActivityPicker';
import { Button } from '../../../components/Button';
import { CartButtonSpacer } from '../../../components/CartButton';
import { DayPicker } from '../../../components/DayPicker';
import { LinkButton } from '../../../components/LinkButton';
import { AppHeader } from '../../../components/AppHeader';
import { Paragraph } from '../../../components/Paragraph';
import { placesLabel } from '../../../components/SeanceStatus';
import { SessionSlot } from '../../../components/SessionSlot';
import { Tag } from '../../../components/Tag';
import { Title } from '../../../components/Title';
import { addDays, Day, dayOf, today } from '../../../utils/dates';
import { colors, fonts, sizes, space } from '../../../theme';

const WIDE = 900;
const MEDIUM = 600;
const LARGE = 1150;
const MAX_WIDTH = 1200;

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

// UC01 and the entry of UC06: the coming sessions with their free places, open to visitors.
export default function PlanningScreen() {
  const router = useRouter();
  const { status } = useAuth();
  const signedIn = status === 'signedIn';
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const columns = width >= LARGE ? 3 : width >= MEDIUM ? 2 : 1;
  const [start, setStart] = useState<Day>(today());
  const [day, setDay] = useState<Day>(today());
  const [activity, setActivity] = useState<string | null>(null);
  const [planning, setPlanning] = useState<Planning>();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  // Reloaded each time the screen comes back: places change, and the client may return from a booking.
  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<Planning>(`/planning?du=${start}`, {
        signal: controller.signal,
      }).then(
        (data) => {
          setPlanning(data);
          setError(undefined);
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setError(failure.message);
        },
      );
      return () => controller.abort();
    }, [start, signedIn, attempt]),
  );

  const seances = planning?.seances ?? [];
  const shown = seances.filter((seance) => activity === null || seance.activite === activity);
  const onDay = (list: PlanningSeance[], date: Day) => list.filter((seance) => dayOf(seance.debut) === date);
  const days = planning === undefined ? [] : Array.from({ length: 7 }, (_, index) => addDays(planning.debut, index));
  const closed = (date: Day) => onDay(seances, date).length === 0;
  // Today may have no lessons (Sunday): start on the next open day.
  const selected = days.includes(day) && !closed(day) ? day : (days.find((date) => !closed(date)) ?? day);
  const open = (seance: PlanningSeance) => !seance.annulee && new Date(seance.debut) > new Date();
  const choose = (seance: PlanningSeance) => router.push(signedIn ? `/seance/${seance.id}` : '/login');
  const goTo = (date: Day) => {
    setStart(date);
    setDay(date);
  };

  return (
    <ScrollView style={styles.root}>
      <AppHeader />

      <View style={[styles.page, styles.content]}>
        <View style={styles.heading}>
          <Tag label="Aqualine · Planning" />
          <Title>Planning</Title>
          <Paragraph>
            {signedIn
              ? 'Choisissez une activité et un jour, puis la séance à réserver.'
              : 'Choisissez une activité et un jour. Connectez-vous ensuite pour réserver votre place.'}
          </Paragraph>
        </View>

        <View style={styles.panel}>
          <View style={[styles.filters, wide && styles.filtersWide]}>
            <ActivityPicker activities={planning?.activites ?? []} value={activity} onChange={setActivity} />
          </View>

          <View style={styles.body}>
            {error !== undefined && planning === undefined ? (
              <View style={styles.heading}>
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
                  showCount={columns > 1}
                  onSelect={setDay}
                  onRange={goTo}
                />

                {onDay(shown, selected).length === 0 ? (
                  <Paragraph>
                    {closed(selected) ? 'Pas de cours ces jours-là.' : `Pas de cours ${activity} ce jour-là. Choisissez un autre jour.`}
                  </Paragraph>
                ) : (
                  <View style={styles.slots}>
                    {onDay(shown, selected).map((seance) => (
                      <View key={seance.id} style={[styles.cell, { width: `${100 / columns}%` }]}>
                        <SessionSlot
                          seance={seance}
                          open={open(seance)}
                          hint={signedIn ? placesLabel(seance.placesLibres, seance.capacite) : 'Se connecter pour réserver'}
                          onPress={() => choose(seance)}
                        />
                      </View>
                    ))}
                  </View>
                )}
              </>
            )}
          </View>

          <View style={[styles.band, wide && styles.bandWide]}>
            <Text style={styles.bandText}>
              Horaires de Bruxelles. Les places peuvent changer jusqu'au début du cours. Pas d'adresse email ? L'accueil réserve pour vous
              au{' '}
              <Text role="link" style={styles.bandPhone} onPress={() => Linking.openURL('tel:+3223553324')}>
                02 355 33 24
              </Text>
              .
            </Text>
            {!signedIn && (
              <View style={styles.bandButton}>
                <Button label="Se connecter pour réserver" onPress={() => router.push('/login')} />
              </View>
            )}
          </View>
        </View>
      </View>

      <View style={[styles.page, styles.footer]}>
        <Text style={styles.footerText}>Kineline · Rue du Boulet 9-15, 1480 Tubize</Text>
      </View>
      <CartButtonSpacer />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  page: {
    width: '100%',
    maxWidth: MAX_WIDTH,
    alignSelf: 'center',
    paddingHorizontal: space.xl,
  },
  content: {
    gap: space.xxxl,
    paddingTop: space.xxxl,
  },
  heading: {
    gap: space.m,
    maxWidth: 640,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.error,
  },
  panel: {
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  // Above the days so the open activity list covers them.
  filters: {
    zIndex: 1,
    gap: space.xl,
    padding: space.xl,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
    backgroundColor: colors.surfaceAlt,
  },
  filtersWide: {
    padding: space.xxl,
  },
  body: {
    gap: space.xl,
    padding: space.xl,
  },
  slots: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: space.l,
    marginHorizontal: -space.s,
  },
  cell: {
    paddingHorizontal: space.s,
  },
  band: {
    gap: space.xl,
    padding: space.xl,
    backgroundColor: colors.primary,
  },
  bandWide: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  bandText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 23,
    color: colors.surface,
  },
  bandPhone: {
    fontFamily: fonts.semibold,
    color: colors.accent,
    textDecorationLine: 'underline',
  },
  bandButton: {
    width: 320,
    maxWidth: '100%',
  },
  footer: {
    paddingVertical: space.xxl,
  },
  footerText: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.muted,
  },
});
