import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { Button } from '../../components/Button';
import { LinkButton } from '../../components/LinkButton';
import { Paragraph } from '../../components/Paragraph';
import { placesLabel } from '../../components/SeanceStatus';
import { StaffLayout } from '../../components/StaffLayout';
import { Tag } from '../../components/Tag';
import { Title } from '../../components/Title';
import { colors, fonts, sizes, space } from '../../theme';
import { Day, dayOf, formatLongDay, formatRange, formatTime, today } from '../../utils/dates';

type PlanningSeance = { id: number; activite: string; debut: string; capacite: number; placesLibres: number; annulee: boolean };

type Planning = { debut: Day; fin: Day; precedent: Day | null; suivant: Day | null; seances: PlanningSeance[] };

type ClientDetail = {
  id: string;
  nom: string;
  prenom: string;
  abonnements: { activite: string; statut: string }[];
  reservations: { seanceId: number }[];
};

// The front desk books a session for a client, mostly for clients without an account.
export default function DeskBooking() {
  const router = useRouter();
  const { client: clientId } = useLocalSearchParams<{ client: string }>();
  const [client, setClient] = useState<ClientDetail>();
  const [planning, setPlanning] = useState<Planning>();
  const [start, setStart] = useState<Day>(today());
  const [activity, setActivity] = useState<string>();
  const [loadError, setLoadError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<number | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string }>();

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

  const activities = [...new Set(client.abonnements.filter((card) => card.statut === 'actif').map((card) => card.activite))];
  const shown = activity !== undefined && activities.includes(activity) ? activity : activities[0];
  const booked = new Set(client.reservations.map((booking) => booking.seanceId));
  const seances = planning.seances.filter((seance) => seance.activite === shown && new Date(seance.debut) > new Date());

  async function book(seance: PlanningSeance) {
    setBusy(seance.id);
    setResult(undefined);
    try {
      await api(`/clients/${clientId}/reservations`, { method: 'POST', body: { seanceId: seance.id } });
      setResult({ ok: true, text: `Séance réservée : ${formatLongDay(dayOf(seance.debut))} à ${formatTime(seance.debut)}.` });
      setAttempt((count) => count + 1);
    } catch (e) {
      setResult({ ok: false, text: e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <StaffLayout active="clients">
      <LinkButton label="Retour à la fiche" onPress={() => router.navigate({ pathname: '/accueil/clients', params: { id: client.id } })} />
      <View style={styles.heading}>
        <Title>Réserver une séance</Title>
        <Paragraph>{`Pour ${client.prenom} ${client.nom}. La séance est prise sur sa formule de l'activité.`}</Paragraph>
      </View>

      {activities.length === 0 ? (
        <View style={styles.section}>
          <Paragraph>Ce client n'a pas de formule active. Vendez-lui d'abord une formule.</Paragraph>
          <View style={styles.action}>
            <Button label="Vendre une formule" onPress={() => router.push({ pathname: '/accueil/vente', params: { client: client.id } })} />
          </View>
        </View>
      ) : (
        <View style={styles.section}>
          <View role="radiogroup" accessibilityLabel="Activités" style={styles.chips}>
            {activities.map((name) => {
              const checked = name === shown;
              return (
                <Pressable
                  key={name}
                  accessibilityRole="radio"
                  aria-checked={checked}
                  onPress={() => setActivity(name)}
                  style={[styles.chip, checked && styles.chipChecked]}
                >
                  <Text style={[styles.chipLabel, checked && styles.chipLabelChecked]}>{name}</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.range}>
            <Text style={styles.rangeLabel}>{formatRange(planning.debut, planning.fin)}</Text>
            <View style={styles.rangeLinks}>
              {planning.precedent !== null && <LinkButton label="Semaine précédente" onPress={() => setStart(planning.precedent!)} />}
              {planning.suivant !== null && <LinkButton label="Semaine suivante" onPress={() => setStart(planning.suivant!)} />}
            </View>
          </View>

          {result !== undefined && (
            <Text role={result.ok ? 'status' : 'alert'} style={result.ok ? styles.success : styles.error}>
              {result.text}
            </Text>
          )}

          {seances.length === 0 ? (
            <Paragraph>{`Pas de séance ${shown} à venir cette semaine.`}</Paragraph>
          ) : (
            <View style={styles.list}>
              {seances.map((seance) => (
                <View key={seance.id} style={styles.row}>
                  <View style={styles.rowText}>
                    <Text style={styles.strong}>
                      {formatLongDay(dayOf(seance.debut))} · {formatTime(seance.debut)}
                    </Text>
                    <Text style={styles.small}>{placesLabel(seance.placesLibres, seance.capacite)}</Text>
                  </View>
                  {booked.has(seance.id) ? (
                    <Tag label="Réservée" />
                  ) : seance.annulee ? (
                    <Tag label="Annulée" tone="neutral" />
                  ) : seance.placesLibres <= 0 ? (
                    <Tag label="Complet" tone="neutral" />
                  ) : (
                    <View style={styles.rowButton}>
                      <Button
                        label="Réserver"
                        variant="secondary"
                        onPress={() => book(seance)}
                        loading={busy === seance.id}
                        disabled={busy !== null && busy !== seance.id}
                      />
                    </View>
                  )}
                </View>
              ))}
            </View>
          )}
        </View>
      )}
    </StaffLayout>
  );
}

const styles = StyleSheet.create({
  heading: {
    gap: space.m,
  },
  section: {
    gap: space.xl,
  },
  action: {
    width: 280,
    maxWidth: '100%',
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
  chipLabel: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
  },
  chipLabelChecked: {
    color: colors.surface,
  },
  range: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.m,
  },
  rangeLabel: {
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.text,
  },
  rangeLinks: {
    flexDirection: 'row',
    gap: space.xl,
  },
  list: {
    borderWidth: sizes.border,
    borderColor: colors.border,
    borderBottomWidth: 0,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.m,
    paddingVertical: space.m,
    paddingHorizontal: space.l,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  rowText: {
    flexShrink: 1,
    gap: space.xs,
  },
  rowButton: {
    width: 180,
  },
  strong: {
    fontFamily: fonts.bold,
    fontSize: 15,
    color: colors.text,
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  success: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.primary,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.error,
  },
});
