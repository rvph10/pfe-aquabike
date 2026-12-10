import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { ActivityTabs } from '../../components/ActivityTabs';
import { Chips } from '../../components/Chips';
import { PageHeader } from '../../components/PageHeader';
import { Paragraph } from '../../components/Paragraph';
import { StaffLayout } from '../../components/StaffLayout';
import { colors, fonts, sizes, space, textSize } from '../../theme';
import { addDays, Day, formatDayMonth, formatRange, toLongDate } from '../../utils/dates';

type Creneau = {
  creneauId: number;
  activite: string;
  jourSemaine: number;
  heureDebut: string;
  seances: number;
  places: number;
  inscrits: number;
  absents: number;
  annulees: number;
  enAttente: number;
};

type Bilan = {
  seances: number;
  places: number;
  inscrits: number;
  presents: number;
  absents: number;
  prevues: number;
  annuleesFauteInscrits: number;
  clientsActifs: number;
};

type Semaine = { debut: Day; places: number; inscrits: number; absents: number };

type Statistiques = {
  semaines: number;
  du: Day;
  au: Day;
  activites: { id: number; nom: string }[];
  periode: Bilan;
  precedente: Bilan;
  parSemaine: Semaine[];
  creneaux: Creneau[];
  relances: { sauvees: number; annulees: number };
};

const PERIODS = [
  { weeks: 4, label: '4 semaines', before: 'aux 4 semaines précédentes' },
  { weeks: 13, label: '3 mois', before: 'aux 3 mois précédents' },
  { weeks: 52, label: '12 mois', before: 'aux 12 mois précédents' },
];

// Slots listed under the grid: the least filled, to watch.
const WATCHED = 3;

const days = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

// Both charts split the places the same way, from the baseline up.
const parts = [
  { label: 'Venus', color: colors.primary },
  { label: 'Absents', color: colors.primarySoft },
  { label: 'Places libres', color: colors.surfaceAlt },
];

// The width a column needs to carry its rate, then its date.
const RATE_WIDTH = 46;
const DATE_WIDTH = 64;
const SCALE_WIDTH = 44;

function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString('fr-BE')} ${count === 1 ? one : many}`;
}

function rateOf(part: number, whole: number): number | null {
  return whole === 0 ? null : Math.round((part / whole) * 100);
}

// "+6 points", "−2 points", "Comme avant".
function change(now: number | null, before: number | null, one: string, many: string): string | undefined {
  if (now === null || before === null) return undefined;
  const delta = now - before;
  if (delta === 0) return 'Comme avant';
  return `${delta > 0 ? '+' : '−'}${plural(Math.abs(delta), one, many)}`;
}

function time(creneau: { heureDebut: string }): string {
  return creneau.heureDebut.slice(0, 5).replace(':', 'h').replace(/^0/, '');
}

function slotName(creneau: Creneau): string {
  return `${days[creneau.jourSemaine - 1]} ${time(creneau)} · ${creneau.activite}`;
}

// B10 (UC26): how full the sessions were over a period, compared with the period before, week by week and slot by
// slot, then what became of the small classes. The clients who stopped coming are a filter of the client list.
export default function StatistiquesScreen() {
  const [weeks, setWeeks] = useState(PERIODS[0].weeks);
  const [activiteId, setActiviteId] = useState<number | null>(null);
  const [stats, setStats] = useState<Statistiques>();
  const [loadError, setLoadError] = useState<string>();

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      const query = `semaines=${weeks}${activiteId === null ? '' : `&activiteId=${activiteId}`}`;
      api<Statistiques>(`/statistiques?${query}`, { signal: controller.signal }).then(
        (data) => {
          setStats(data);
          setLoadError(undefined);
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setLoadError(failure.message);
        },
      );
      return () => controller.abort();
    }, [weeks, activiteId]),
  );

  if (stats === undefined) {
    return (
      <StaffLayout active="statistiques">
        <PageHeader title="Statistiques" />
        {loadError === undefined ? (
          <Paragraph>Chargement…</Paragraph>
        ) : (
          <Text role="alert" style={styles.error}>
            {loadError}
          </Text>
        )}
      </StaffLayout>
    );
  }

  const period = PERIODS.find((item) => item.weeks === stats.semaines) ?? PERIODS[0];
  const { periode, precedente } = stats;
  const fill = rateOf(periode.inscrits, periode.places);
  const presence = rateOf(periode.presents, periode.presents + periode.absents);
  const held = stats.creneaux.filter((creneau) => creneau.seances > 0);
  const watched = [...held]
    .sort((a, b) => (rateOf(a.inscrits, a.places) ?? 0) - (rateOf(b.inscrits, b.places) ?? 0))
    .slice(0, WATCHED);
  const full = held.filter((creneau) => creneau.inscrits >= creneau.places).sort((a, b) => b.enAttente - a.enAttente);
  const activityName = stats.activites.find((activite) => activite.id === activiteId)?.nom ?? null;

  return (
    <StaffLayout active="statistiques">
      <PageHeader title="Statistiques">
        <Paragraph>
          Du {toLongDate(stats.du)} au {toLongDate(stats.au)}, comparé {period.before}. Séances annulées par le centre exclues.
        </Paragraph>
      </PageHeader>

      <View style={styles.filters}>
        <Chips
          label="Période"
          options={PERIODS.map((item) => ({ value: item.weeks, label: item.label }))}
          value={weeks}
          onChange={setWeeks}
        />
        <ActivityTabs
          all
          activities={stats.activites.map((activite) => activite.nom)}
          value={activityName}
          onChange={(name) => setActiviteId(stats.activites.find((activite) => activite.nom === name)?.id ?? null)}
        />
      </View>

      <View role="list" style={styles.figures}>
        <Figure
          label="Remplissage"
          value={fill === null ? '–' : `${fill} %`}
          change={change(fill, rateOf(precedente.inscrits, precedente.places), 'point', 'points')}
          foot={`${plural(periode.inscrits, 'inscrit', 'inscrits')} pour ${plural(periode.places, 'place', 'places')}`}
        />
        <Figure
          label="Présence"
          value={presence === null ? '–' : `${presence} %`}
          change={change(presence, rateOf(precedente.presents, precedente.presents + precedente.absents), 'point', 'points')}
          foot="des inscrits sont venus (présences notées)"
        />
        <Figure
          label="Annulées faute d'inscrits"
          value={plural(periode.annuleesFauteInscrits, 'séance', 'séances')}
          change={change(periode.annuleesFauteInscrits, precedente.annuleesFauteInscrits, 'séance', 'séances')}
          foot={`sur ${plural(periode.prevues, 'séance prévue', 'séances prévues')}`}
        />
        <Figure
          label="Clients actifs"
          value={periode.clientsActifs.toLocaleString('fr-BE')}
          change={change(periode.clientsActifs, precedente.clientsActifs, 'client', 'clients')}
          foot="avec une carte en cours"
        />
      </View>

      <View style={styles.section}>
        <SectionHeading
          title="Remplissage par semaine"
          hint="Part des places réservées. Un inscrit sans présence notée compte comme venu."
        />
        <Legend />
        <WeekColumns key={`${weeks}-${activiteId}`} weeks={stats.parSemaine} />
      </View>

      <View style={styles.section}>
        <SectionHeading title="Remplissage par créneau" hint="La semaine type du centre, en moyenne sur la période." />
        {stats.creneaux.length === 0 ? (
          <Paragraph>Aucun créneau pour cette activité.</Paragraph>
        ) : (
          <>
            <Legend />
            <WeekSlots creneaux={stats.creneaux} />
          </>
        )}
      </View>

      <View style={styles.columns}>
        <View style={styles.column}>
          <SectionHeading title="Créneaux à surveiller" hint="Les moins remplis." />
          {watched.length === 0 ? (
            <Paragraph>Aucune séance sur la période.</Paragraph>
          ) : (
            watched.map((creneau) => (
              <SlotRow
                key={creneau.creneauId}
                title={slotName(creneau)}
                detail={`${(creneau.inscrits / creneau.seances).toLocaleString('fr-BE', { maximumFractionDigits: 1 })} inscrits en moyenne sur ${Math.round(creneau.places / creneau.seances)}${creneau.annulees > 0 ? ` · ${plural(creneau.annulees, 'séance annulée', 'séances annulées')}` : ''}`}
                value={`${rateOf(creneau.inscrits, creneau.places)} %`}
              />
            ))
          )}
        </View>
        <View style={styles.column}>
          <SectionHeading title="Créneaux complets" hint="Toutes les séances étaient complètes." />
          {full.length === 0 ? (
            <Paragraph>Aucun créneau complet sur la période.</Paragraph>
          ) : (
            full.map((creneau) => (
              <SlotRow
                key={creneau.creneauId}
                title={slotName(creneau)}
                detail={
                  creneau.enAttente === 0
                    ? "Personne en liste d'attente"
                    : `${(creneau.enAttente / creneau.seances).toLocaleString('fr-BE', { maximumFractionDigits: 1 })} en attente par séance en moyenne`
                }
                value="100 %"
              />
            ))
          )}
        </View>
      </View>

      <View style={styles.columns}>
        <View style={styles.column}>
          <SectionHeading
            title="Séances relancées"
            hint="Il manquait des inscrits la veille de l'annulation automatique : les clients qui pouvaient venir ont reçu un email."
          />
          <SlotRow title="Sauvées" detail="Assez d'inscrits, la séance a eu lieu" value={plural(stats.relances.sauvees, 'séance', 'séances')} />
          <SlotRow title="Annulées" detail="Pas assez d'inscrits malgré l'email" value={plural(stats.relances.annulees, 'séance', 'séances')} />
        </View>
      </View>
    </StaffLayout>
  );
}

function SectionHeading({ title, hint }: { title: string; hint: string }) {
  return (
    <View style={styles.heading}>
      <Text role="heading" style={styles.sectionTitle}>
        {title}
      </Text>
      <Text style={styles.small}>{hint}</Text>
    </View>
  );
}

function Figure({ label, value, change, foot }: { label: string; value: string; change?: string; foot: string }) {
  return (
    <View role="listitem" style={styles.figure}>
      <Text style={styles.figureLabel}>{label}</Text>
      <View style={styles.figureLine}>
        <Text style={styles.figureValue}>{value}</Text>
        {change !== undefined && <Text style={styles.change}>{change}</Text>}
      </View>
      <Text style={styles.small}>{foot}</Text>
    </View>
  );
}

function Legend() {
  return (
    <View style={styles.legend}>
      {parts.map((part) => (
        <View key={part.label} style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: part.color }]} />
          <Text style={styles.small}>{part.label}</Text>
        </View>
      ))}
    </View>
  );
}

// One column a week, its full height being the places offered. A column pressed or hovered writes its week out below.
function WeekColumns({ weeks }: { weeks: Semaine[] }) {
  const [chosen, setChosen] = useState<Day>();
  const [width, setWidth] = useState(0);
  const shown = weeks.find((week) => week.debut === chosen) ?? weeks[weeks.length - 1];
  const slot = width / weeks.length;
  const dateStep = slot === 0 ? weeks.length : Math.ceil(DATE_WIDTH / slot);
  const describe = (week: Semaine) =>
    week.places === 0
      ? `${formatRange(week.debut, addDays(week.debut, 6))} : aucune séance.`
      : `${formatRange(week.debut, addDays(week.debut, 6))} : ${plural(week.inscrits, 'inscrit', 'inscrits')} pour ${plural(week.places, 'place', 'places')} (${rateOf(week.inscrits, week.places)} %), dont ${plural(week.absents, 'absent', 'absents')}.`;

  return (
    <View style={styles.chart}>
      <View style={styles.plot}>
        <View style={styles.scale}>
          <Text style={styles.small}>100 %</Text>
          <Text style={styles.small}>50 %</Text>
          <Text style={styles.small}>0 %</Text>
        </View>
        <View style={styles.weeks} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
          <View style={[styles.line, { top: 0 }]} />
          <View style={[styles.line, { top: '50%' }]} />
          {weeks.map((week) => (
            <Pressable
              key={week.debut}
              accessibilityRole="button"
              accessibilityLabel={describe(week)}
              aria-selected={week.debut === shown.debut}
              onPress={() => setChosen(week.debut)}
              onHoverIn={() => setChosen(week.debut)}
              style={styles.week}
            >
              {week.places > 0 && (
                <View style={[styles.weekPlaces, week.debut === shown.debut && styles.weekChosen]}>
                  {slot >= RATE_WIDTH && <Text style={styles.weekRate}>{`${rateOf(week.inscrits, week.places)} %`}</Text>}
                  {week.absents > 0 && (
                    <View style={[styles.absents, styles.weekPart, { height: `${(week.absents / week.places) * 100}%` }]} />
                  )}
                  <View style={[styles.venus, { height: `${((week.inscrits - week.absents) / week.places) * 100}%` }]} />
                </View>
              )}
            </Pressable>
          ))}
        </View>
      </View>
      <View style={styles.dates}>
        {weeks.map((week, index) => (
          <View key={week.debut} style={styles.dateSlot}>
            {(weeks.length - 1 - index) % dateStep === 0 && (
              <Text numberOfLines={1} style={[styles.small, styles.date, week.debut === shown.debut && styles.dateChosen]}>
                {formatDayMonth(week.debut)}
              </Text>
            )}
          </View>
        ))}
      </View>
      <Text style={styles.detail}>{describe(shown)}</Text>
    </View>
  );
}

// The weekly slots under their day, in the order of the day.
function WeekSlots({ creneaux }: { creneaux: Creneau[] }) {
  const open = days
    .map((name, index) => ({
      name,
      slots: creneaux
        .filter((creneau) => creneau.jourSemaine === index + 1)
        .sort((a, b) => a.heureDebut.localeCompare(b.heureDebut)),
    }))
    .filter((day) => day.slots.length > 0);

  return (
    <View style={styles.days}>
      {open.map((day) => (
        <View key={day.name} style={styles.day}>
          <Text role="heading" style={styles.dayName}>
            {day.name}
          </Text>
          {day.slots.map((creneau) => (
            <View key={creneau.creneauId} style={styles.slot}>
              <View style={styles.slotLine}>
                <Text style={styles.slotTime}>{time(creneau)}</Text>
                <Text style={styles.slotRate}>
                  {creneau.seances === 0 ? '–' : `${rateOf(creneau.inscrits, creneau.places)} %`}
                </Text>
              </View>
              <View style={styles.meter}>
                {creneau.places > 0 && (
                  <>
                    <View style={[styles.venus, { width: `${((creneau.inscrits - creneau.absents) / creneau.places) * 100}%` }]} />
                    {creneau.absents > 0 && (
                      <View style={[styles.absents, styles.meterPart, { width: `${(creneau.absents / creneau.places) * 100}%` }]} />
                    )}
                  </>
                )}
              </View>
              <Text style={styles.small}>{creneau.activite}</Text>
              <Text style={styles.small}>
                {creneau.seances === 0 ? 'Aucune séance' : plural(creneau.absents, 'absent', 'absents')}
              </Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

function SlotRow({ title, detail, value }: { title: string; detail: string; value: string }) {
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.small}>{detail}</Text>
      </View>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  filters: {
    gap: space.m,
  },
  figures: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.l,
  },
  figure: {
    flexGrow: 1,
    flexBasis: 220,
    gap: space.xs,
    padding: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  figureLabel: {
    fontFamily: fonts.semibold,
    fontSize: textSize.small,
    color: colors.muted,
  },
  figureLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: space.m,
  },
  figureValue: {
    fontFamily: fonts.extrabold,
    fontSize: 32,
    lineHeight: 36,
    color: colors.primary,
  },
  change: {
    fontFamily: fonts.semibold,
    fontSize: textSize.small,
    color: colors.text,
  },
  section: {
    gap: space.l,
    paddingTop: space.xl,
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
  },
  columns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xxl,
    paddingTop: space.xl,
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
  },
  column: {
    flexGrow: 1,
    flexBasis: 360,
    gap: space.s,
  },
  heading: {
    gap: space.xs,
  },
  sectionTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 17,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  chart: {
    gap: space.s,
  },
  plot: {
    flexDirection: 'row',
    gap: space.m,
  },
  scale: {
    width: SCALE_WIDTH,
    height: 220,
    marginVertical: -10,
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  weeks: {
    flex: 1,
    height: 200,
    flexDirection: 'row',
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.muted,
  },
  line: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  week: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 2,
  },
  weekPlaces: {
    width: '100%',
    maxWidth: 56,
    height: '100%',
    justifyContent: 'flex-end',
    backgroundColor: colors.surfaceAlt,
  },
  weekChosen: {
    outlineStyle: 'solid',
    outlineWidth: sizes.focus,
    outlineColor: colors.primary,
  },
  weekRate: {
    textAlign: 'center',
    fontFamily: fonts.bold,
    fontSize: textSize.small,
    color: colors.primary,
  },
  venus: {
    backgroundColor: colors.primary,
  },
  absents: {
    backgroundColor: colors.primarySoft,
  },
  weekPart: {
    borderBottomWidth: 2,
    borderBottomColor: colors.surface,
  },
  dates: {
    flexDirection: 'row',
    marginLeft: SCALE_WIDTH + space.m,
  },
  dateSlot: {
    flex: 1,
    height: 22,
    alignItems: 'center',
  },
  date: {
    width: DATE_WIDTH,
    maxWidth: DATE_WIDTH,
    textAlign: 'center',
  },
  dateChosen: {
    fontFamily: fonts.semibold,
    color: colors.primary,
  },
  detail: {
    padding: space.l,
    backgroundColor: colors.surfaceAlt,
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.text,
  },
  days: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: space.l,
    rowGap: space.xxl,
  },
  day: {
    flexGrow: 1,
    flexBasis: 140,
  },
  dayName: {
    paddingBottom: space.s,
    borderBottomWidth: sizes.focus,
    borderBottomColor: colors.primary,
    fontFamily: fonts.bold,
    fontSize: textSize.small,
    color: colors.primary,
  },
  slot: {
    gap: space.xs,
    paddingVertical: space.m,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  slotLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  slotTime: {
    fontFamily: fonts.semibold,
    fontSize: textSize.body,
    color: colors.text,
  },
  slotRate: {
    fontFamily: fonts.extrabold,
    fontSize: textSize.body,
    color: colors.primary,
  },
  meter: {
    height: 10,
    flexDirection: 'row',
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt,
  },
  meterPart: {
    marginLeft: 2,
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: space.l,
    rowGap: space.s,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
  },
  swatch: {
    width: 16,
    height: 16,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.m,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  rowText: {
    flexGrow: 1,
    flexBasis: 220,
    gap: space.xs,
  },
  rowTitle: {
    fontFamily: fonts.semibold,
    fontSize: textSize.body,
    color: colors.text,
  },
  rowValue: {
    fontFamily: fonts.extrabold,
    fontSize: 20,
    color: colors.primary,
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
