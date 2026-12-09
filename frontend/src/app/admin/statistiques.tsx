import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { ActivityTabs } from '../../components/ActivityTabs';
import { LinkButton } from '../../components/LinkButton';
import { PageHeader } from '../../components/PageHeader';
import { Paragraph } from '../../components/Paragraph';
import { StaffLayout } from '../../components/StaffLayout';
import { Tag } from '../../components/Tag';
import { isActive } from '../../components/isActive';
import { colors, fonts, sizes, space } from '../../theme';
import { dayOf, formatShortDate } from '../../utils/dates';

type Creneau = {
  creneauId: number;
  activite: string;
  jourSemaine: number;
  heureDebut: string;
  seances: number;
  places: number;
  inscrits: number;
  presents: number;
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
  semainesAbsence: number;
  creneaux: Creneau[];
  clients: Client[];
  relances: { sauvees: number; annulees: number };
};

const days = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

// Three steps of the palette, always written out as a percentage: the colour only helps to scan the week.
const levels = [
  { label: 'Moins de 50 %', from: 0, background: colors.surfaceAlt, text: colors.primary },
  { label: '50 à 79 %', from: 50, background: colors.primarySoft, text: colors.primaryDark },
  { label: '80 % et plus', from: 80, background: colors.primary, text: colors.surface },
];

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function fillRate(inscrits: number, places: number): number | null {
  return places === 0 ? null : Math.round((inscrits / places) * 100);
}

function levelOf(rate: number) {
  return levels.filter((level) => rate >= level.from).at(-1) ?? levels[0];
}

// "9h00".
function slotTime(creneau: Creneau): string {
  return creneau.heureDebut.slice(0, 5).replace(':', 'h').replace(/^0/, '');
}

function slotName(creneau: Creneau): string {
  return `${days[creneau.jourSemaine - 1]} · ${slotTime(creneau)}`;
}

// B10 (UC26): fill rate of each weekly slot, the clients with a card who stopped coming, and what became of the small
// classes whose clients were asked to fill them.
export default function StatistiquesScreen() {
  const [stats, setStats] = useState<Statistiques>();
  const [loadError, setLoadError] = useState<string>();
  const [chosenActivite, setChosenActivite] = useState<string>();

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<Statistiques>('/statistiques', { signal: controller.signal }).then(
        (data) => {
          setStats(data);
          setLoadError(undefined);
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setLoadError(failure.message);
        },
      );
      return () => controller.abort();
    }, []),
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

  const activites = [...new Set(stats.creneaux.map((creneau) => creneau.activite))];
  const activite = chosenActivite ?? activites[0];
  const creneaux = stats.creneaux.filter((creneau) => creneau.activite === activite);
  const held = creneaux.filter((creneau) => creneau.seances > 0);
  const average = fillRate(
    held.reduce((sum, creneau) => sum + creneau.inscrits, 0),
    held.reduce((sum, creneau) => sum + creneau.places, 0),
  );
  const seances = held.reduce((sum, creneau) => sum + creneau.seances, 0);
  const presentsPerSeance = seances === 0 ? null : held.reduce((sum, creneau) => sum + creneau.presents, 0) / seances;
  const fullest = held.reduce<Creneau | undefined>(
    (best, creneau) =>
      best === undefined || (fillRate(creneau.inscrits, creneau.places) ?? 0) > (fillRate(best.inscrits, best.places) ?? 0)
        ? creneau
        : best,
    undefined,
  );
  const absents = stats.clients.filter((client) => client.absent);
  const presents = stats.clients.filter((client) => !client.absent).sort((a, b) => b.venues - a.venues);

  return (
    <StaffLayout active="statistiques">
      <PageHeader title="Statistiques">
        <Paragraph>
          Sur les {stats.semaines} dernières semaines, séances annulées exclues. Une réservation sans présence notée compte
          comme une venue.
        </Paragraph>
      </PageHeader>

      <View style={styles.wideSection}>
        <Text role="heading" style={styles.sectionTitle}>
          Remplissage des créneaux
        </Text>
        <ActivityTabs activities={activites} value={activite} onChange={setChosenActivite} />
        <View style={styles.figures}>
          <Figure label="Remplissage moyen" value={average === null ? 'Aucune séance' : `${average} %`} />
          <Figure label="Créneau le plus rempli" value={fullest === undefined ? 'Aucune séance' : slotName(fullest)} />
          <Figure
            label="Présents notés par séance"
            value={presentsPerSeance === null ? 'Aucune séance' : `${presentsPerSeance.toLocaleString('fr-BE', { maximumFractionDigits: 1 })} en moyenne`}
          />
        </View>
        {creneaux.length === 0 ? (
          <Paragraph>Aucun créneau pour cette activité.</Paragraph>
        ) : (
          <WeekGrid key={activite} creneaux={creneaux} sunday={stats.creneaux.some((creneau) => creneau.jourSemaine === 7)} />
        )}
      </View>

      <View style={styles.section}>
        <Text role="heading" style={styles.sectionTitle}>
          Séances relancées
        </Text>
        <Paragraph>
          Séances qui manquaient d'inscrits la veille de leur annulation automatique : les clients qui pouvaient venir ont reçu un
          email.
        </Paragraph>
        <CountRow label="Sauvées" detail="Assez d'inscrits, la séance a eu lieu" count={stats.relances.sauvees} />
        <CountRow label="Annulées" detail="Pas assez d'inscrits malgré l'email" count={stats.relances.annulees} />
      </View>

      <View style={styles.section}>
        <Text role="heading" style={styles.sectionTitle}>
          Absents depuis {stats.semainesAbsence} semaines
        </Text>
        <Paragraph>Clients avec une carte en cours qui ne sont pas venus depuis {stats.semainesAbsence} semaines.</Paragraph>
        {absents.length === 0 ? (
          <Paragraph>Aucun client absent.</Paragraph>
        ) : (
          absents.map((client) => (
            <ClientRow
              key={client.id}
              client={client}
              detail={
                client.derniereVenue === null
                  ? `Jamais venu depuis l'achat de sa carte, le ${formatShortDate(dayOf(client.depuisLe))}`
                  : `Dernière venue le ${formatShortDate(dayOf(client.derniereVenue))}`
              }
            />
          ))
        )}
      </View>

      <View style={styles.section}>
        <Text role="heading" style={styles.sectionTitle}>
          Fréquentation
        </Text>
        {presents.length === 0 ? (
          <Paragraph>Aucun client avec une carte en cours.</Paragraph>
        ) : (
          presents.map((client) => (
            <ClientRow
              key={client.id}
              client={client}
              detail={`${plural(client.venues, 'séance', 'séances')} en ${stats.semaines} semaines${
                client.derniereVenue === null ? '' : ` · dernière le ${formatShortDate(dayOf(client.derniereVenue))}`
              }`}
            />
          ))
        )}
      </View>
    </StaffLayout>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.figure}>
      <Text style={styles.small}>{label}</Text>
      <Text style={styles.figureValue}>{value}</Text>
    </View>
  );
}

// The weekly slots of one activity: days across, start times down. A cell opens the slot's numbers below the grid.
function WeekGrid({ creneaux, sunday }: { creneaux: Creneau[]; sunday: boolean }) {
  const columns = sunday ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5, 6];
  const times = [...new Set(creneaux.map((creneau) => creneau.heureDebut))].sort();
  const [selectedId, setSelectedId] = useState<number>();
  const selected = creneaux.find((creneau) => creneau.creneauId === selectedId);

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
        {times.map((time) => (
          <View key={time} role="row" style={styles.gridRow}>
            <Text role="rowheader" style={[styles.timeCell, styles.timeLabel]}>
              {time.slice(0, 5).replace(':', 'h').replace(/^0/, '')}
            </Text>
            {columns.map((day) => {
              const creneau = creneaux.find((item) => item.jourSemaine === day && item.heureDebut === time);
              if (creneau === undefined) return <View key={day} role="cell" style={styles.cell} />;
              const rate = creneau.seances === 0 ? null : fillRate(creneau.inscrits, creneau.places);
              const level = rate === null ? undefined : levelOf(rate);
              const chosen = creneau.creneauId === selectedId;
              return (
                <Pressable
                  key={day}
                  role="cell"
                  accessibilityRole="button"
                  accessibilityLabel={`${slotName(creneau)} : ${rate === null ? 'pas de séance' : `${rate} %`}`}
                  aria-selected={chosen}
                  onPress={() => setSelectedId(chosen ? undefined : creneau.creneauId)}
                  style={(state) => [
                    styles.cell,
                    styles.slot,
                    level !== undefined && { borderColor: level.background, backgroundColor: level.background },
                    (chosen || isActive(state)) && styles.slotActive,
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
        <Text style={styles.small}>– : pas de séance sur la période · case vide : pas de créneau</Text>
      </View>

      {selected === undefined ? (
        <Paragraph>Choisissez un créneau pour voir ses séances, ses inscrits et ses présents.</Paragraph>
      ) : (
        <View style={styles.detail}>
          <Text style={styles.rowTitle}>{slotName(selected)}</Text>
          <Text style={styles.small}>
            {selected.seances === 0
              ? 'Aucune séance sur la période.'
              : `${plural(selected.seances, 'séance', 'séances')} · ${selected.inscrits} inscrits pour ${selected.places} places · ${plural(selected.presents, 'présent', 'présents')}`}
          </Text>
        </View>
      )}
    </View>
  );
}

function CountRow({ label, detail, count }: { label: string; detail: string; count: number }) {
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{label}</Text>
        <Text style={styles.small}>{detail}</Text>
      </View>
      <Text style={styles.rateValue}>{plural(count, 'séance', 'séances')}</Text>
    </View>
  );
}

function ClientRow({ client, detail }: { client: Client; detail: string }) {
  const router = useRouter();
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>
          {client.nom} {client.prenom}
        </Text>
        <Text style={styles.small}>{detail}</Text>
      </View>
      {client.absent && <Tag label="Absent" tone="neutral" />}
      <LinkButton label="Voir la fiche" onPress={() => router.push({ pathname: '/accueil/clients', params: { id: client.id } })} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    maxWidth: 720,
    gap: space.s,
    paddingTop: space.xl,
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
  },
  sectionTitle: {
    paddingBottom: space.s,
    fontFamily: fonts.extrabold,
    fontSize: 17,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  wideSection: {
    maxWidth: 1100,
    gap: space.l,
    paddingTop: space.xl,
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
  },
  figures: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.s,
  },
  figure: {
    flexGrow: 1,
    flexBasis: 200,
    gap: space.xs,
    padding: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  figureValue: {
    fontFamily: fonts.extrabold,
    fontSize: 24,
    color: colors.primary,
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
    fontSize: 14,
    color: colors.text,
  },
  dayHeader: {
    flex: 1,
    textAlign: 'center',
    fontFamily: fonts.bold,
    fontSize: 12,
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
    fontSize: 15,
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
  detail: {
    gap: space.xs,
    padding: space.l,
    backgroundColor: colors.surfaceAlt,
  },
  rateValue: {
    fontFamily: fonts.extrabold,
    fontSize: 20,
    color: colors.primary,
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
    flexBasis: 240,
    gap: space.xs,
  },
  rowTitle: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.text,
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
});

