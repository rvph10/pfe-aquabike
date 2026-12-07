import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { LinkButton } from '../../components/LinkButton';
import { Paragraph } from '../../components/Paragraph';
import { StaffLayout } from '../../components/StaffLayout';
import { Tag } from '../../components/Tag';
import { Title } from '../../components/Title';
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

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

// B10 (UC26): fill rate of each weekly slot, the clients with a card who stopped coming, and what became of the small
// classes whose clients were asked to fill them.
export default function StatistiquesScreen() {
  const [stats, setStats] = useState<Statistiques>();
  const [loadError, setLoadError] = useState<string>();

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
        <Title>Statistiques</Title>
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
  const absents = stats.clients.filter((client) => client.absent);
  const presents = stats.clients.filter((client) => !client.absent).sort((a, b) => b.venues - a.venues);

  return (
    <StaffLayout active="statistiques">
      <View style={styles.heading}>
        <Title>Statistiques</Title>
        <Paragraph>
          Sur les {stats.semaines} dernières semaines, séances annulées exclues. Une réservation sans présence notée compte
          comme une venue.
        </Paragraph>
      </View>

      <View style={styles.section}>
        <Text role="heading" style={styles.sectionTitle}>
          Remplissage des créneaux
        </Text>
        {activites.map((activite) => (
          <View key={activite} style={styles.group}>
            <Text style={styles.groupTitle}>{activite}</Text>
            {stats.creneaux
              .filter((creneau) => creneau.activite === activite)
              .map((creneau) => (
                <SlotRow key={creneau.creneauId} creneau={creneau} />
              ))}
          </View>
        ))}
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

function SlotRow({ creneau }: { creneau: Creneau }) {
  const rate = creneau.places === 0 ? null : Math.round((creneau.inscrits / creneau.places) * 100);
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>
          {days[creneau.jourSemaine - 1]} · {creneau.heureDebut.slice(0, 5).replace(':', 'h')}
        </Text>
        <Text style={styles.small}>
          {creneau.seances === 0
            ? 'Aucune séance sur la période.'
            : `${plural(creneau.seances, 'séance', 'séances')} · ${creneau.inscrits} inscrits pour ${creneau.places} places · ${plural(creneau.presents, 'présent', 'présents')}`}
        </Text>
      </View>
      {rate !== null && (
        <View style={styles.rate}>
          <Text style={styles.rateValue}>{rate} %</Text>
          <View style={styles.track} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={[styles.fill, { width: `${Math.min(rate, 100)}%` }]} />
          </View>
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
  heading: {
    maxWidth: 720,
    gap: space.m,
  },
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
  group: {
    paddingBottom: space.l,
  },
  groupTitle: {
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.muted,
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
  rate: {
    width: 140,
    gap: space.xs,
  },
  rateValue: {
    fontFamily: fonts.extrabold,
    fontSize: 20,
    color: colors.primary,
  },
  track: {
    height: 8,
    backgroundColor: colors.surfaceAlt,
  },
  fill: {
    height: 8,
    backgroundColor: colors.primary,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
});
