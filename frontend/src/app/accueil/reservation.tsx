import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { ActivityPicker } from '../../components/ActivityPicker';
import { Button } from '../../components/Button';
import { DayPicker } from '../../components/DayPicker';
import { LinkButton } from '../../components/LinkButton';
import { Paragraph } from '../../components/Paragraph';
import { SeanceDialog } from '../../components/SeanceDialog';
import { placesLabel } from '../../components/SeanceStatus';
import { SessionSlot } from '../../components/SessionSlot';
import { StaffLayout } from '../../components/StaffLayout';
import { Title } from '../../components/Title';
import { colors, fonts, sizes, space } from '../../theme';
import { addDays, Day, dayOf, formatLongDay, formatTime, today } from '../../utils/dates';

// Slots per row from the width of the list, as on the client's planning.
const THREE_COLUMNS = 1000;
const TWO_COLUMNS = 480;

type PlanningSeance = {
  id: number;
  activite: string;
  debut: string;
  fin: string;
  capacite: number;
  placesLibres: number;
  annulee: boolean;
};

type Planning = { debut: Day; fin: Day; precedent: Day | null; suivant: Day | null; seances: PlanningSeance[] };

type ClientDetail = {
  id: string;
  nom: string;
  prenom: string;
  abonnements: { activite: string; statut: string }[];
  reservations: { seanceId: number }[];
};

// The front desk books a session for a client, mostly for clients without an account.
// Same planning as the client's: an activity, a day, then the session.
export default function DeskBooking() {
  const router = useRouter();
  const { client: clientId } = useLocalSearchParams<{ client: string }>();
  const [client, setClient] = useState<ClientDetail>();
  const [planning, setPlanning] = useState<Planning>();
  const [start, setStart] = useState<Day>(today());
  const [day, setDay] = useState<Day>(today());
  const [activity, setActivity] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [confirming, setConfirming] = useState<PlanningSeance>();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string }>();
  const [slotsWidth, setSlotsWidth] = useState(0);

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      Promise.all([
        api<ClientDetail>(`/clients/${clientId}`, { signal: controller.signal }),
        api<Planning>(`/planning?du=${start}`, { signal: controller.signal }),
      ]).then(
        ([detail, week]) => {
          setClient(detail);
          setPlanning(week);
          setLoadError(undefined);
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setLoadError(failure.message);
        },
      );
      return () => controller.abort();
    }, [clientId, start, attempt]),
  );

  if (client === undefined || planning === undefined) {
    return (
      <StaffLayout active="clients">
        {loadError === undefined ? (
          <Paragraph>Chargement…</Paragraph>
        ) : (
          <View style={styles.section}>
            <Text role="alert" style={styles.error}>
              {loadError}
            </Text>
            <LinkButton label="Réessayer" onPress={() => setAttempt((count) => count + 1)} />
          </View>
        )}
      </StaffLayout>
    );
  }

  // Only the activities of the client's active passes: the session is taken on one of them.
  const activities = [...new Set(client.abonnements.filter((card) => card.statut === 'actif').map((card) => card.activite))];
  const booked = new Set(client.reservations.map((booking) => booking.seanceId));
  const seances = planning.seances.map((seance) => ({ ...seance, reservee: booked.has(seance.id) }));
  const chosen = activity !== null && activities.includes(activity) ? activity : null;
  const shown = seances.filter((seance) => (chosen === null ? activities.includes(seance.activite) : seance.activite === chosen));
  const onDay = (date: Day) => shown.filter((seance) => dayOf(seance.debut) === date);
  const days = Array.from({ length: 7 }, (_, index) => addDays(planning.debut, index));
  const closed = (date: Day) => !seances.some((seance) => dayOf(seance.debut) === date);
  // Today may have no lessons (Sunday): start on the next open day.
  const selected = days.includes(day) && !closed(day) ? day : (days.find((date) => !closed(date)) ?? day);
  const open = (seance: (typeof seances)[number]) =>
    !seance.annulee && !seance.reservee && seance.placesLibres > 0 && new Date(seance.debut) > new Date();
  const columns = slotsWidth >= THREE_COLUMNS ? 3 : slotsWidth >= TWO_COLUMNS ? 2 : 1;
  const goTo = (date: Day) => {
    setStart(date);
    setDay(date);
  };

  async function book(seance: PlanningSeance) {
    setBusy(true);
    setResult(undefined);
    try {
      await api(`/clients/${clientId}/reservations`, { method: 'POST', body: { seanceId: seance.id } });
      setResult({ ok: true, text: `Séance réservée : ${seance.activite}, ${formatLongDay(dayOf(seance.debut))} à ${formatTime(seance.debut)}.` });
      setConfirming(undefined);
      setAttempt((count) => count + 1);
    } catch (e) {
      setResult({ ok: false, text: e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <StaffLayout active="clients">
      <LinkButton label="Retour à la fiche" onPress={() => router.navigate({ pathname: '/accueil/clients', params: { id: client.id } })} />
      <View style={styles.heading}>
        <Title>Réserver une séance</Title>
        <Paragraph>{`Pour ${client.prenom} ${client.nom}. Choisissez une activité et un jour, puis la séance à réserver.`}</Paragraph>
      </View>

      {activities.length === 0 ? (
        <View style={styles.section}>
          <Paragraph>Ce client n'a pas de formule active. Vendez-lui d'abord une formule.</Paragraph>
          <View style={styles.action}>
            <Button label="Vendre une formule" onPress={() => router.push({ pathname: '/accueil/vente', params: { client: client.id } })} />
          </View>
        </View>
      ) : (
        <View style={styles.panel}>
          <View style={styles.filters}>
            <ActivityPicker activities={activities} value={chosen} onChange={setActivity} />
          </View>

          <View style={styles.body}>
            {result?.ok && (
              <Text role="status" style={styles.message}>
                {result.text}
              </Text>
            )}

            <DayPicker
              range={planning}
              seances={seances}
              shown={shown}
              selected={selected}
              showCount={columns > 1}
              onSelect={setDay}
              onRange={goTo}
            />

            <View onLayout={(event) => setSlotsWidth(event.nativeEvent.layout.width)}>
              {onDay(selected).length === 0 ? (
                <Paragraph>
                  {closed(selected)
                    ? 'Pas de cours ces jours-là.'
                    : `Pas de cours ${chosen ?? 'pour ses activités'} ce jour-là. Choisissez un autre jour.`}
                </Paragraph>
              ) : (
                <View style={styles.slots}>
                  {onDay(selected).map((seance) => (
                    <View key={seance.id} style={[styles.cell, { width: `${100 / columns}%` }]}>
                      <SessionSlot
                        seance={seance}
                        open={open(seance)}
                        hint={placesLabel(seance.placesLibres, seance.capacite)}
                        onPress={() => {
                          setResult(undefined);
                          setConfirming(seance);
                        }}
                      />
                    </View>
                  ))}
                </View>
              )}
            </View>
          </View>

          <View style={styles.band}>
            <Text style={styles.bandText}>
              Horaires de Bruxelles. La séance est prise sur la formule de l'activité du client, qui la retrouve dans ses réservations.
            </Text>
          </View>
        </View>
      )}

      {confirming !== undefined && (
        <SeanceDialog
          tag="Réservation"
          title={'Réserver cette séance ?'}
          confirmLabel="Confirmer la réservation"
          activite={confirming.activite}
          debut={confirming.debut}
          fin={confirming.fin}
          note={`Pour ${client.prenom} ${client.nom}. La séance est prise sur sa carte ${confirming.activite}.`}
          keepLabel="Choisir une autre séance"
          busy={busy}
          error={result?.ok === false ? result.text : undefined}
          onConfirm={() => book(confirming)}
          onClose={() => {
            setConfirming(undefined);
            setResult(undefined);
          }}
        />
      )}
    </StaffLayout>
  );
}

const styles = StyleSheet.create({
  heading: {
    gap: space.m,
    maxWidth: 640,
  },
  section: {
    gap: space.xl,
  },
  action: {
    width: 280,
    maxWidth: '100%',
  },
  panel: {
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  // Above the days so the open activity list covers them.
  filters: {
    zIndex: 1,
    padding: space.xl,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
    backgroundColor: colors.surfaceAlt,
  },
  body: {
    gap: space.xl,
    padding: space.xl,
  },
  message: {
    padding: space.l,
    backgroundColor: colors.surfaceAlt,
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.primary,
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
    padding: space.xl,
    backgroundColor: colors.primary,
  },
  bandText: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 23,
    color: colors.surface,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.error,
  },
});
