import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { ActivityTabs } from '../../components/ActivityTabs';
import { LinkButton } from '../../components/LinkButton';
import { PageHeader } from '../../components/PageHeader';
import { Paragraph } from '../../components/Paragraph';
import { StaffLayout } from '../../components/StaffLayout';
import { isActive } from '../../components/isActive';
import { colors, fonts, sizes, space, textSize } from '../../theme';
import { addDays, Day, dayOf, formatLongDay, formatRange, formatShortDay, formatTime, today } from '../../utils/dates';

type Seance = {
  id: number;
  activite: string;
  debut: string;
  capacite: number;
  inscrits: number;
  enAttente: number;
  annulee: boolean;
  motif: string | null;
  requis: number | null;
};

type Semaine = { du: Day; au: Day; activites: string[]; seances: Seance[] };

// From this width the seven days sit side by side.
const WIDE = 1100;

// "Aquabike · 16/16 · 3 en attente", "Aquapower · 3/16 · il en faut 7", "Aquapower · annulée".
function describe(seance: Seance): string {
  if (seance.annulee) return `${seance.activite} · annulée`;
  const extra =
    seance.enAttente > 0 ? ` · ${seance.enAttente} en attente` : seance.requis !== null ? ` · il en faut ${seance.requis}` : '';
  return `${seance.activite} · ${seance.inscrits}/${seance.capacite}${extra}`;
}

// The week's sessions for the staff, with their places, to answer the phone and to open a session's sheet.
export default function Planning() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const [day, setDay] = useState<Day>(today());
  const [week, setWeek] = useState<Semaine>();
  const [activity, setActivity] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<Semaine>(`/presences/semaine?jour=${day}`, { signal: controller.signal }).then(
        (data) => {
          setWeek(data);
          setLoadError(undefined);
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setLoadError(failure.message);
        },
      );
      return () => controller.abort();
    }, [day, attempt]),
  );

  const thisWeek = week !== undefined && today() >= week.du && today() <= week.au;
  const days = week === undefined ? [] : [0, 1, 2, 3, 4, 5, 6].map((offset) => addDays(week.du, offset));
  const shown = week?.seances.filter((seance) => activity === null || seance.activite === activity) ?? [];

  return (
    <StaffLayout active="planning">
      <PageHeader title="Planning">
        <Paragraph>
          {week === undefined ? 'Séances et places de la semaine.' : `${formatRange(week.du, week.au)}. Choisissez une séance pour voir ses inscrits ou réserver pour un client.`}
        </Paragraph>
        <View role="group" accessibilityLabel="Choisir la semaine" style={styles.switch}>
          {[
            { label: '‹', target: addDays(week?.du ?? day, -7), name: 'Semaine précédente', current: false },
            { label: 'Cette semaine', target: today(), name: 'Cette semaine', current: thisWeek },
            { label: '›', target: addDays(week?.du ?? day, 7), name: 'Semaine suivante', current: false },
          ].map((item) => (
            <Pressable
              key={item.label}
              accessibilityRole="button"
              accessibilityLabel={item.name}
              aria-pressed={item.current}
              onPress={() => setDay(item.target)}
              style={(state) => [styles.switchButton, item.current ? styles.switchOn : isActive(state) && styles.switchHovered]}
            >
              <Text style={[styles.switchLabel, item.current && styles.onDark]}>{item.label}</Text>
            </Pressable>
          ))}
        </View>
      </PageHeader>

      {week !== undefined && <ActivityTabs all activities={week.activites} value={activity} onChange={setActivity} />}

      {loadError !== undefined && (
        <View style={styles.day}>
          <Text role="alert" style={styles.error}>
            {loadError}
          </Text>
          <LinkButton label="Réessayer" onPress={() => setAttempt((count) => count + 1)} />
        </View>
      )}
      {week === undefined ? (
        loadError === undefined && <Paragraph>Chargement…</Paragraph>
      ) : (
        <View style={[styles.week, wide && styles.weekWide]}>
          {days.map((current) => {
            const mine = shown.filter((seance) => dayOf(seance.debut) === current);
            const isToday = current === today();
            return (
              <View key={current} style={[styles.day, wide && styles.dayWide]}>
                <View style={[styles.dayHead, isToday && styles.dayHeadToday]}>
                  <Text role="heading" style={[styles.dayName, isToday && styles.onDark]}>
                    {wide ? formatShortDay(current) : formatLongDay(current)}
                  </Text>
                </View>
                {mine.length === 0 ? (
                  <Text style={styles.small}>Pas de cours</Text>
                ) : (
                  mine.map((seance) => (
                    <Slot
                      key={seance.id}
                      seance={seance}
                      onPress={() =>
                        router.navigate({ pathname: '/accueil/aujourdhui', params: { jour: current, seance: String(seance.id) } })
                      }
                    />
                  ))
                )}
              </View>
            );
          })}
        </View>
      )}
    </StaffLayout>
  );
}

function Slot({ seance, onPress }: { seance: Seance; onPress: () => void }) {
  const fill = Math.min(1, seance.inscrits / Math.max(1, seance.capacite));
  const full = seance.inscrits >= seance.capacite;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${formatTime(seance.debut)}, ${describe(seance)}${seance.motif === null ? '' : `, ${seance.motif}`}`}
      onPress={onPress}
      style={(state) => [styles.slot, seance.annulee && styles.slotCancelled, isActive(state) && styles.slotHovered]}
    >
      <Text style={[styles.time, seance.annulee && styles.cancelledText]}>{formatTime(seance.debut)}</Text>
      <Text style={[styles.what, seance.annulee && styles.cancelledText, seance.requis !== null && styles.warning]}>
        {describe(seance)}
      </Text>
      {seance.motif !== null && <Text style={styles.small}>{seance.motif}</Text>}
      {!seance.annulee && (
        <View style={styles.bar}>
          <View
            style={[
              styles.barFill,
              { width: `${fill * 100}%` },
              full ? styles.barFull : seance.requis !== null && styles.barWarning,
            ]}
          />
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  switch: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignSelf: 'flex-start',
  },
  switchButton: {
    minWidth: sizes.touch,
    minHeight: sizes.touch,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderWidth: sizes.border,
    borderColor: colors.primary,
    marginLeft: -sizes.border,
    backgroundColor: colors.surface,
  },
  switchOn: {
    backgroundColor: colors.primary,
  },
  switchHovered: {
    backgroundColor: colors.surfaceAlt,
  },
  switchLabel: {
    fontFamily: fonts.semibold,
    fontSize: textSize.small,
    color: colors.primary,
  },
  onDark: {
    color: colors.surface,
  },
  week: {
    gap: space.xl,
  },
  weekWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.s,
  },
  day: {
    gap: space.s,
  },
  dayWide: {
    flex: 1,
    minWidth: 0,
  },
  dayHead: {
    paddingVertical: space.s,
    paddingHorizontal: space.s,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  dayHeadToday: {
    backgroundColor: colors.primary,
    borderBottomColor: colors.primary,
  },
  dayName: {
    fontFamily: fonts.bold,
    fontSize: textSize.small,
    color: colors.primary,
  },
  slot: {
    gap: space.xs,
    padding: space.s,
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  slotCancelled: {
    backgroundColor: colors.surfaceAlt,
  },
  slotHovered: {
    borderColor: colors.primary,
  },
  time: {
    fontFamily: fonts.bold,
    fontSize: textSize.body,
    color: colors.text,
  },
  what: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.text,
  },
  cancelledText: {
    color: colors.muted,
    textDecorationLine: 'line-through',
  },
  warning: {
    fontFamily: fonts.semibold,
    color: colors.warning,
  },
  bar: {
    height: 6,
    backgroundColor: colors.surfaceAlt,
  },
  barFill: {
    height: '100%',
    backgroundColor: colors.primarySoft,
  },
  barFull: {
    backgroundColor: colors.primary,
  },
  barWarning: {
    backgroundColor: colors.warning,
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.muted,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.error,
  },
});
