import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { Button } from '../components/Button';
import { LinkButton } from '../components/LinkButton';
import { AppHeader } from '../components/AppHeader';
import { Paragraph } from '../components/Paragraph';
import { placesLabel, SeanceStatus } from '../components/SeanceStatus';
import { Tag } from '../components/Tag';
import { Title } from '../components/Title';
import { addDays, Day, dayOf, formatDayNumber, formatLongDay, formatRange, formatTime, formatWeekday, today } from '../utils/dates';
import { colors, fonts, sizes, space } from '../theme';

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
                <View style={styles.range}>
                  <Text style={styles.rangeLabel}>{formatRange(planning.debut, planning.fin)}</Text>
                  <View style={styles.arrows}>
                    <RangeButton label="Jours précédents" glyph="‹" target={planning.precedent} onPress={goTo} />
                    <RangeButton label="Jours suivants" glyph="›" target={planning.suivant} onPress={goTo} />
                  </View>
                </View>

                <View style={styles.days}>
                  {days.map((date) => {
                    const count = onDay(shown, date).length;
                    const isClosed = closed(date);
                    const isSelected = date === selected;
                    const summary = isClosed ? 'Fermé' : count === 0 ? 'Pas de cours' : `${count} cours`;
                    return (
                      <Pressable
                        key={date}
                        accessibilityRole="button"
                        accessibilityState={{
                          selected: isSelected,
                          disabled: isClosed,
                        }}
                        accessibilityLabel={`${formatLongDay(date)}, ${summary.toLowerCase()}`}
                        disabled={isClosed}
                        onPress={() => setDay(date)}
                        style={(state) => [
                          styles.day,
                          isClosed && styles.dayClosed,
                          isSelected ? styles.daySelected : !isClosed && isActive(state) && styles.dayActive,
                        ]}
                      >
                        <Text style={[styles.dayName, isClosed && styles.dayTextClosed, isSelected && styles.dayTextSelected]}>
                          {formatWeekday(date)}
                        </Text>
                        <Text style={[styles.dayNumber, isClosed && styles.dayTextClosed, isSelected && styles.dayTextSelected]}>
                          {formatDayNumber(date)}
                        </Text>
                        {columns > 1 && <Text style={[styles.dayCount, isSelected && styles.dayTextSelected]}>{summary}</Text>}
                      </Pressable>
                    );
                  })}
                </View>

                {onDay(shown, selected).length === 0 ? (
                  <Paragraph>
                    {closed(selected) ? 'Pas de cours ces jours-là.' : `Pas de cours ${activity} ce jour-là. Choisissez un autre jour.`}
                  </Paragraph>
                ) : (
                  <View style={styles.slots}>
                    {onDay(shown, selected).map((seance) => (
                      <View key={seance.id} style={[styles.cell, { width: `${100 / columns}%` }]}>
                        <Slot seance={seance} open={open(seance)} signedIn={signedIn} onPress={() => choose(seance)} />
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
    </ScrollView>
  );
}

// Hovered on a computer, pressed on a phone. `hovered` only exists on web.
function isActive(state: { pressed: boolean; hovered?: boolean }): boolean {
  return state.pressed || state.hovered === true;
}

function ActivityPicker({
  activities,
  value,
  onChange,
}: {
  activities: string[];
  value: string | null;
  onChange: (activity: string | null) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const options: { label: string; value: string | null }[] = [
    { label: 'Toutes les activités', value: null },
    ...activities.map((name) => ({ label: name, value: name })),
  ];

  return (
    <View style={styles.filter}>
      <Text style={styles.label}>Activité</Text>
      <View style={styles.anchor}>
        <Pressable
          accessibilityRole="combobox"
          accessibilityLabel="Activité"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded(!expanded)}
          style={(state) => [styles.field, styles.picker, (expanded || isActive(state)) && styles.fieldFocused]}
        >
          <Text style={styles.fieldText}>{value ?? 'Toutes les activités'}</Text>
          <View style={[styles.chevron, expanded && styles.chevronUp]} />
        </Pressable>
        {expanded && (
          <View role="list" style={styles.options}>
            {options.map((option) => {
              const isSelected = option.value === value;
              return (
                <Pressable
                  key={option.label}
                  role="option"
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => {
                    onChange(option.value);
                    setExpanded(false);
                  }}
                  style={(state) => [styles.option, isActive(state) && styles.optionHovered]}
                >
                  <Text style={[styles.optionLabel, isSelected && styles.optionLabelSelected]}>{option.label}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
    </View>
  );
}

function RangeButton({ label, glyph, target, onPress }: { label: string; glyph: string; target: Day | null; onPress: (day: Day) => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: target === null }}
      disabled={target === null}
      onPress={() => target !== null && onPress(target)}
      style={(state) => [styles.rangeButton, target === null ? styles.rangeButtonDisabled : isActive(state) && styles.rangeButtonActive]}
    >
      {(state) => (
        <Text style={[styles.rangeGlyph, target === null ? styles.dayTextClosed : isActive(state) && styles.rangeGlyphActive]}>{glyph}</Text>
      )}
    </Pressable>
  );
}

function Slot({ seance, open, signedIn, onPress }: { seance: PlanningSeance; open: boolean; signedIn: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${seance.activite}, ${formatTime(seance.debut)} à ${formatTime(seance.fin)}`}
      disabled={!open}
      onPress={onPress}
      style={[styles.slot, !open && styles.slotClosed]}
    >
      {(state) => {
        const active = isActive(state);
        return (
          <>
            <View style={styles.time}>
              <Text style={[styles.start, !open && styles.closedText]}>{formatTime(seance.debut)}</Text>
              <Text style={styles.end}>à {formatTime(seance.fin)}</Text>
            </View>
            <View style={styles.slotText}>
              <Text style={[styles.activity, !open && styles.closedText]}>{seance.activite}</Text>
              <SeanceStatus seance={seance} />
              {open && (
                <Text style={styles.hint}>
                  {signedIn ? placesLabel(seance.placesLibres, seance.capacite) : 'Se connecter pour réserver'}
                </Text>
              )}
            </View>
            {open && (
              <View style={[styles.arrow, active && styles.arrowActive]}>
                <Text style={[styles.arrowGlyph, active && styles.arrowGlyphActive]}>→</Text>
              </View>
            )}
          </>
        );
      }}
    </Pressable>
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
  filter: {
    maxWidth: 480,
    gap: space.s,
  },
  anchor: {
    position: 'relative',
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
  },
  field: {
    height: sizes.control,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  fieldFocused: {
    borderColor: colors.primary,
  },
  picker: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fieldText: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.text,
  },
  chevron: {
    width: 9,
    height: 9,
    marginBottom: space.xs,
    borderRightWidth: 2,
    borderBottomWidth: 2,
    borderColor: colors.primary,
    transform: [{ rotate: '45deg' }],
  },
  chevronUp: {
    marginBottom: 0,
    marginTop: space.xs,
    transform: [{ rotate: '225deg' }],
  },
  options: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    marginTop: space.xs,
    borderWidth: sizes.border,
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  option: {
    minHeight: sizes.touch,
    justifyContent: 'center',
    paddingHorizontal: space.l,
  },
  optionHovered: {
    backgroundColor: colors.surfaceAlt,
  },
  optionLabel: {
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.text,
  },
  optionLabelSelected: {
    fontFamily: fonts.semibold,
    color: colors.primary,
  },
  body: {
    gap: space.xl,
    padding: space.xl,
  },
  range: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.l,
  },
  rangeLabel: {
    flexShrink: 1,
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.text,
  },
  arrows: {
    flexDirection: 'row',
    gap: space.s,
  },
  rangeButton: {
    width: sizes.touch,
    height: sizes.touch,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: sizes.border,
    borderColor: colors.primary,
  },
  rangeButtonDisabled: {
    borderColor: colors.border,
  },
  rangeButtonActive: {
    backgroundColor: colors.primary,
  },
  rangeGlyph: {
    fontFamily: fonts.bold,
    fontSize: 24,
    lineHeight: 28,
    color: colors.primary,
  },
  rangeGlyphActive: {
    color: colors.accent,
  },
  days: {
    flexDirection: 'row',
    gap: space.s,
  },
  day: {
    flex: 1,
    minHeight: sizes.control,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: space.m,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  dayClosed: {
    backgroundColor: colors.surfaceAlt,
  },
  daySelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  dayActive: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceAlt,
  },
  dayName: {
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  dayNumber: {
    fontFamily: fonts.extrabold,
    fontSize: 24,
    color: colors.primary,
  },
  dayCount: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.muted,
  },
  dayTextClosed: {
    color: colors.muted,
  },
  dayTextSelected: {
    color: colors.surface,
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
  slot: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.l,
    padding: space.xl,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  slotClosed: {
    backgroundColor: colors.surfaceAlt,
  },
  time: {
    width: 76,
  },
  start: {
    fontFamily: fonts.extrabold,
    fontSize: 24,
    color: colors.primary,
  },
  end: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.muted,
  },
  slotText: {
    flex: 1,
    gap: space.s,
  },
  activity: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    color: colors.text,
  },
  closedText: {
    color: colors.muted,
  },
  hint: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
  },
  arrow: {
    width: sizes.touch,
    height: sizes.touch,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  arrowActive: {
    backgroundColor: colors.primary,
  },
  arrowGlyph: {
    fontFamily: fonts.bold,
    fontSize: 20,
    color: colors.primary,
  },
  arrowGlyphActive: {
    color: colors.accent,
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
