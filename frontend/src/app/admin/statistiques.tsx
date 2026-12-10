import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { ActivityTabs } from '../../components/ActivityTabs';
import { LinkButton } from '../../components/LinkButton';
import { PageHeader } from '../../components/PageHeader';
import { Paragraph } from '../../components/Paragraph';
import { StaffLayout } from '../../components/StaffLayout';
import { isActive } from '../../components/isActive';
import { colors, fonts, sizes, space, textSize } from '../../theme';
import { Day, dayOf, formatShortDate, toLongDate } from '../../utils/dates';

type Creneau = {
  creneauId: number;
  activite: string;
  jourSemaine: number;
  heureDebut: string;
  seances: number;
  places: number;
  inscrits: number;
  presents: number;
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

type Client = {
  id: string;
  nom: string;
  prenom: string;
  venues: number;
  derniereVenue: string | null;
  depuisLe: string;
  absent: boolean;
};

type Statistiques = {
  semaines: number;
  du: Day;
  au: Day;
  activites: { id: number; nom: string }[];
  periode: Bilan;
  precedente: Bilan;
  parSemaine: { debut: Day; places: number; inscrits: number }[];
  creneaux: Creneau[];
  semainesAbsence: number;
  clients: Client[];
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

// One hue from light to dark, the rate always written out: the colour only helps to scan the week.
const levels = [
  { label: 'Moins de 40 %', from: 0, background: colors.surfaceAlt, text: colors.primary },
  { label: '40 à 69 %', from: 40, background: colors.primarySoft, text: colors.primaryDark },
  { label: '70 à 89 %', from: 70, background: colors.primary, text: colors.surface },
  { label: '90 % et plus', from: 90, background: colors.primaryDark, text: colors.surface },
];

function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString('fr-BE')} ${count === 1 ? one : many}`;
}

function rateOf(part: number, whole: number): number | null {
  return whole === 0 ? null : Math.round((part / whole) * 100);
}

function levelOf(rate: number) {
  return levels.filter((level) => rate >= level.from).at(-1) ?? levels[0];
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
// slot, then what became of the small classes and the clients who stopped coming.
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
  const absents = stats.clients.filter((client) => client.absent);
  const activityName = stats.activites.find((activite) => activite.id === activiteId)?.nom ?? null;

  return (
    <StaffLayout active="statistiques">
      <PageHeader title="Statistiques">
        <Paragraph>
          Du {toLongDate(stats.du)} au {toLongDate(stats.au)}, comparé {period.before}. Séances annulées par le centre exclues.
        </Paragraph>
      </PageHeader>

      <View style={styles.filters}>
        <View role="radiogroup" accessibilityLabel="Période" style={styles.chips}>
          {PERIODS.map((item) => {
            const checked = item.weeks === weeks;
            return (
              <Pressable
                key={item.weeks}
                accessibilityRole="radio"
                aria-checked={checked}
                onPress={() => setWeeks(item.weeks)}
                style={(state) => [styles.chip, checked ? styles.chipChecked : isActive(state) && styles.chipHovered]}
              >
                <Text style={[styles.chipLabel, checked && styles.chipLabelChecked]}>{item.label}</Text>
              </Pressable>
            );
          })}
        </View>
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
        <SectionHeading title="Inscrits par semaine" hint="Barre foncée : inscrits. Barre claire : places proposées." />
        <WeekBars weeks={stats.parSemaine} />
      </View>

      <View style={styles.section}>
        <SectionHeading title="Remplissage par créneau" hint="Inscrits sur places, en moyenne sur la période." />
        {stats.creneaux.length === 0 ? (
          <Paragraph>Aucun créneau pour cette activité.</Paragraph>
        ) : (
          <WeekGrid key={`${weeks}-${activiteId}`} creneaux={stats.creneaux} />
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
        <View style={styles.column}>
          <SectionHeading
            title={`Absents depuis ${stats.semainesAbsence} semaines`}
            hint={`Clients avec une carte en cours, toutes activités, qui ne sont pas venus depuis ${stats.semainesAbsence} semaines.`}
          />
          {absents.length === 0 ? (
            <Paragraph>Aucun client absent.</Paragraph>
          ) : (
            absents.map((client) => <ClientRow key={client.id} client={client} />)
          )}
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

// Places offered behind, bookings in front, on one scale. A bar pressed or hovered writes its week out below.
function WeekBars({ weeks }: { weeks: Statistiques['parSemaine'] }) {
  const [chosen, setChosen] = useState<Day>();
  const top = Math.max(1, ...weeks.map((week) => week.places));
  const shown = weeks.find((week) => week.debut === chosen) ?? weeks.at(-1);
  const describe = (week: Statistiques['parSemaine'][number]) =>
    `Semaine du ${formatShortDate(week.debut)} : ${plural(week.inscrits, 'inscrit', 'inscrits')} pour ${plural(week.places, 'place', 'places')}`;

  return (
    <View style={styles.chart}>
      <View style={styles.bars}>
        {weeks.map((week) => (
          <Pressable
            key={week.debut}
            accessibilityRole="button"
            accessibilityLabel={describe(week)}
            aria-selected={week.debut === shown?.debut}
            onPress={() => setChosen(week.debut)}
            onHoverIn={() => setChosen(week.debut)}
            style={styles.barSlot}
          >
            <View style={[styles.barPlaces, { height: `${(week.places / top) * 100}%` }, week.debut === shown?.debut && styles.barChosen]}>
              <View style={[styles.barInscrits, { height: week.places === 0 ? 0 : `${(week.inscrits / week.places) * 100}%` }]} />
            </View>
          </Pressable>
        ))}
      </View>
      <View style={styles.axis}>
        <Text style={styles.small}>{weeks.length > 0 && formatShortDate(weeks[0].debut)}</Text>
        <Text style={styles.small}>{weeks.length > 0 && formatShortDate(weeks[weeks.length - 1].debut)}</Text>
      </View>
      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: colors.primary }]} />
          <Text style={styles.small}>Inscrits</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: colors.primarySoft }]} />
          <Text style={styles.small}>Places</Text>
        </View>
      </View>
      {shown !== undefined && <Text style={styles.detail}>{describe(shown)}</Text>}
    </View>
  );
}

// The weekly slots: days across, start times down. With every activity shown, slots at the same time add up.
function WeekGrid({ creneaux }: { creneaux: Creneau[] }) {
  const columns = creneaux.some((creneau) => creneau.jourSemaine === 7) ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5, 6];
  const times = [...new Set(creneaux.map((creneau) => creneau.heureDebut))].sort();
  const [selected, setSelected] = useState<string>();
  const cellOf = (day: number, start: string) => {
    const mine = creneaux.filter((item) => item.jourSemaine === day && item.heureDebut === start);
    if (mine.length === 0) return undefined;
    const sum = (pick: (item: Creneau) => number) => mine.reduce((total, item) => total + pick(item), 0);
    return {
      key: `${day}-${start}`,
      name: `${days[day - 1]} ${time({ heureDebut: start })} · ${mine.map((item) => item.activite).join(', ')}`,
      seances: sum((item) => item.seances),
      places: sum((item) => item.places),
      inscrits: sum((item) => item.inscrits),
      presents: sum((item) => item.presents),
    };
  };
  const chosen = times.flatMap((start) => columns.map((day) => cellOf(day, start))).find((cell) => cell?.key === selected);

  return (
    <View style={styles.gridBlock}>
      <View role="table" style={styles.grid}>
        <View role="row" style={styles.gridRow}>
          <View style={styles.timeCell} />
          {columns.map((day) => (
            <Text key={day} role="columnheader" style={styles.dayHeader}>
              {days[day - 1].slice(0, 3)}
            </Text>
          ))}
        </View>
        {times.map((start) => (
          <View key={start} role="row" style={styles.gridRow}>
            <Text role="rowheader" style={[styles.timeCell, styles.timeLabel]}>
              {time({ heureDebut: start })}
            </Text>
            {columns.map((day) => {
              const cell = cellOf(day, start);
              if (cell === undefined) return <View key={day} role="cell" style={styles.cell} />;
              const rate = cell.seances === 0 ? null : rateOf(cell.inscrits, cell.places);
              const level = rate === null ? undefined : levelOf(rate);
              const isChosen = cell.key === selected;
              return (
                <Pressable
                  key={day}
                  role="cell"
                  accessibilityRole="button"
                  accessibilityLabel={`${cell.name} : ${rate === null ? 'pas de séance' : `${rate} %`}`}
                  aria-selected={isChosen}
                  onPress={() => setSelected(isChosen ? undefined : cell.key)}
                  style={(state) => [
                    styles.cell,
                    styles.slot,
                    level !== undefined && { borderColor: level.background, backgroundColor: level.background },
                    (isChosen || isActive(state)) && styles.slotActive,
                  ]}
                >
                  <Text style={[styles.rate, level !== undefined && { color: level.text }]}>{rate === null ? '–' : `${rate} %`}</Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      <View style={styles.legend}>
        {levels.map((level) => (
          <View key={level.label} style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: level.background }]} />
            <Text style={styles.small}>{level.label}</Text>
          </View>
        ))}
        <Text style={styles.small}>– : pas de séance sur la période</Text>
      </View>

      {chosen === undefined ? (
        <Text style={styles.small}>Choisissez un créneau pour voir ses séances, ses inscrits et ses présents.</Text>
      ) : (
        <Text style={styles.detail}>
          {chosen.name} :{' '}
          {chosen.seances === 0
            ? 'aucune séance sur la période.'
            : `${plural(chosen.seances, 'séance', 'séances')}, ${plural(chosen.inscrits, 'inscrit', 'inscrits')} pour ${plural(chosen.places, 'place', 'places')}, ${plural(chosen.presents, 'présent', 'présents')}.`}
        </Text>
      )}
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

function ClientRow({ client }: { client: Client }) {
  const router = useRouter();
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>
          {client.nom} {client.prenom}
        </Text>
        <Text style={styles.small}>
          {client.derniereVenue === null
            ? `Jamais venu depuis l'achat de sa carte, le ${formatShortDate(dayOf(client.depuisLe))}`
            : `Dernière venue le ${formatShortDate(dayOf(client.derniereVenue))}`}
        </Text>
      </View>
      <LinkButton label="Voir la fiche" onPress={() => router.push({ pathname: '/accueil/clients', params: { id: client.id } })} />
    </View>
  );
}

const styles = StyleSheet.create({
  filters: {
    gap: space.m,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.s,
  },
  chip: {
    minHeight: sizes.touch,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipChecked: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  chipHovered: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceAlt,
  },
  chipLabel: {
    fontFamily: fonts.semibold,
    fontSize: textSize.small,
    color: colors.primary,
  },
  chipLabelChecked: {
    color: colors.surface,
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
  bars: {
    height: 180,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  barSlot: {
    flex: 1,
    height: '100%',
    justifyContent: 'flex-end',
  },
  barPlaces: {
    justifyContent: 'flex-end',
    backgroundColor: colors.primarySoft,
  },
  barChosen: {
    outlineStyle: 'solid',
    outlineWidth: sizes.focus,
    outlineColor: colors.text,
  },
  barInscrits: {
    backgroundColor: colors.primary,
  },
  axis: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  detail: {
    padding: space.l,
    backgroundColor: colors.surfaceAlt,
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.text,
  },
  gridBlock: {
    gap: space.m,
  },
  grid: {
    gap: space.xs,
  },
  gridRow: {
    flexDirection: 'row',
    gap: space.xs,
  },
  timeCell: {
    width: 64,
  },
  timeLabel: {
    alignSelf: 'center',
    fontFamily: fonts.semibold,
    fontSize: textSize.small,
    color: colors.text,
  },
  dayHeader: {
    flex: 1,
    textAlign: 'center',
    fontFamily: fonts.bold,
    fontSize: textSize.tag,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  cell: {
    flex: 1,
    minHeight: sizes.touch,
  },
  slot: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  slotActive: {
    borderColor: colors.text,
  },
  rate: {
    fontFamily: fonts.extrabold,
    fontSize: textSize.small,
    color: colors.muted,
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
