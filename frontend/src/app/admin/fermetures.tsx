import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { ActivityPicker } from '../../components/ActivityPicker';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { DateField } from '../../components/DateField';
import { LinkButton } from '../../components/LinkButton';
import { PageHeader } from '../../components/PageHeader';
import { Paragraph } from '../../components/Paragraph';
import { SettingsTabs } from '../../components/SettingsTabs';
import { StaffLayout } from '../../components/StaffLayout';
import { TextField } from '../../components/TextField';
import { colors, fonts, sizes, space } from '../../theme';
import { Day, formatLongDay, formatRange, today } from '../../utils/dates';

type Fermeture = {
  id: number;
  dateDebut: Day;
  dateFin: Day;
  motif: string | null;
  activite: string | null;
};

type Activite = { id: number; nom: string };

type Created = {
  id: number;
  seancesAnnulees: number;
  inscritsPrevenus: number;
};

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

// "Du jeudi 24 décembre au vendredi 1 janvier, 9 jours": read back before saving, a wrong day cancels real sessions.
function describePeriod(debut: Day, fin: Day): string {
  const day = (date: Day) => formatLongDay(date).charAt(0).toLowerCase() + formatLongDay(date).slice(1);
  const days = Math.round((Date.parse(`${fin}T00:00:00Z`) - Date.parse(`${debut}T00:00:00Z`)) / 86_400_000) + 1;
  return debut === fin ? `Le ${day(debut)}, 1 jour` : `Du ${day(debut)} au ${day(fin)}, ${days} jours`;
}

// B5 (UC23): the admin closes the centre, or one activity, for a period. Sessions already planned on it are cancelled.
export default function Fermetures() {
  const [fermetures, setFermetures] = useState<Fermeture[]>();
  const [loadError, setLoadError] = useState<string>();
  const [debut, setDebut] = useState<Day | null>(null);
  const [fin, setFin] = useState<Day | null>(null);
  const [motif, setMotif] = useState('');
  const [activites, setActivites] = useState<Activite[]>([]);
  const [activite, setActivite] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [done, setDone] = useState<string>();
  const [sending, setSending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const now = today();

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<Fermeture[]>('/fermetures', { signal: controller.signal }).then(
        (data) => {
          setFermetures(data);
          setLoadError(undefined);
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setLoadError(failure.message);
        },
      );
      return () => controller.abort();
    }, [attempt]),
  );

  // Without the list the closure still works for the whole centre: the picker only offers fewer choices.
  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<Activite[]>('/activites', { signal: controller.signal }).then(setActivites, () => undefined);
      return () => controller.abort();
    }, []),
  );

  async function submit() {
    if (sending) return;
    const found: Record<string, string> = {};
    if (debut === null) found.debut = 'Indiquez le premier jour de fermeture.';
    if (fin === null) found.fin = 'Indiquez le dernier jour de fermeture.';
    else if (debut !== null && fin < debut) found.fin = 'Le dernier jour doit suivre le premier.';
    if (motif.trim() === '') found.motif = 'Indiquez le motif, par exemple « Vacances de Noël ».';
    setErrors(found);
    setFormError(undefined);
    setDone(undefined);
    if (Object.keys(found).length > 0) return;

    setSending(true);
    try {
      const created = await api<Created>('/fermetures', {
        method: 'POST',
        body: {
          dateDebut: debut,
          dateFin: fin,
          motif: motif.trim(),
          activiteId: activites.find((item) => item.nom === activite)?.id ?? null,
        },
      });
      setDone(
        created.seancesAnnulees === 0
          ? "Fermeture enregistrée. Aucune séance n'était prévue sur la période."
          : `Fermeture enregistrée. ${plural(created.seancesAnnulees, 'séance annulée', 'séances annulées')}, ${plural(created.inscritsPrevenus, 'inscrit prévenu', 'inscrits prévenus')} par email.`,
      );
      setDebut(null);
      setFin(null);
      setMotif('');
      setActivite(null);
      setAttempt((count) => count + 1);
    } catch (failure) {
      setFormError((failure as ApiError).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <StaffLayout active="reglages">
      <SettingsTabs active="fermetures" />
      <PageHeader title="Fermetures">
        <Paragraph>
          Aucune séance n'est prévue pendant une fermeture. Les séances déjà planifiées sur la période sont annulées et les inscrits
          reçoivent un email. Leurs séances leur sont rendues.
        </Paragraph>
      </PageHeader>

      <View style={styles.columns}>
        <View style={styles.form}>
          <View style={styles.row}>
            <View style={styles.cell}>
              <DateField label="Premier jour" value={debut} onChange={setDebut} minimumDate={now} initialDate={now} error={errors.debut} />
            </View>
            <View style={styles.cell}>
              <DateField
                label="Dernier jour"
                value={fin}
                onChange={setFin}
                minimumDate={debut ?? now}
                initialDate={debut ?? now}
                error={errors.fin}
              />
            </View>
          </View>
          {debut !== null && fin !== null && fin >= debut && (
            <Text role="status" style={styles.period}>
              {describePeriod(debut, fin)}
            </Text>
          )}
          {/* Above the fields below it, so its open list is not hidden behind them. */}
          <View style={styles.picker}>
            <ActivityPicker activities={activites.map((item) => item.nom)} value={activite} onChange={setActivite} />
          </View>
          <TextField onSubmitEditing={submit} label="Motif" value={motif} onChangeText={setMotif} maxLength={120} error={errors.motif} />
          {formError !== undefined && (
            <Text role="alert" style={styles.error}>
              {formError}
            </Text>
          )}
          {done !== undefined && (
            <Text role="status" style={styles.done}>
              {done}
            </Text>
          )}
          <View style={styles.submit}>
            <Button label="Enregistrer la fermeture" loading={sending} onPress={submit} />
          </View>
        </View>

        <View style={styles.list}>
          <Text role="heading" style={styles.listTitle}>
            Fermetures à venir
          </Text>
          {fermetures === undefined ? (
            loadError === undefined ? (
              <Paragraph>Chargement…</Paragraph>
            ) : (
              <Text role="alert" style={styles.error}>
                {loadError}
              </Text>
            )
          ) : fermetures.length === 0 ? (
            <Paragraph>Aucune fermeture prévue.</Paragraph>
          ) : (
            fermetures.map((fermeture) => (
              <FermetureRow
                key={fermeture.id}
                fermeture={fermeture}
                onDeleted={(message) => {
                  setDone(message);
                  setAttempt((count) => count + 1);
                }}
              />
            ))
          )}
        </View>
      </View>
    </StaffLayout>
  );
}

// Only a closure that has not started can go: the sessions it cancelled open again.
function FermetureRow({ fermeture, onDeleted }: { fermeture: Fermeture; onDeleted: (message: string) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function remove() {
    setBusy(true);
    setError(undefined);
    try {
      const result = await api<{ seancesRetablies: number }>(`/fermetures/${fermeture.id}`, { method: 'DELETE' });
      onDeleted(
        result.seancesRetablies === 0
          ? 'Fermeture supprimée.'
          : `Fermeture supprimée. ${plural(result.seancesRetablies, 'séance remise', 'séances remises')} au planning.`,
      );
    } catch (failure) {
      setError((failure as ApiError).message);
      setBusy(false);
    }
  }

  const period =
    fermeture.dateDebut === fermeture.dateFin ? formatLongDay(fermeture.dateDebut) : formatRange(fermeture.dateDebut, fermeture.dateFin);

  return (
    <View style={styles.item}>
      <Text style={styles.dates}>{period}</Text>
      <Text style={styles.motif}>
        {fermeture.activite ?? 'Tout le centre'}
        {fermeture.motif !== null && ` · ${fermeture.motif}`}
      </Text>
      {fermeture.dateDebut > today() && (
        <View style={styles.actions}>
          <LinkButton
            label="Supprimer"
            onPress={() => {
              setError(undefined);
              setConfirming(true);
            }}
          />
        </View>
      )}
      {confirming && (
        <ConfirmDialog
          tone="danger"
          tag="Suppression"
          title="Supprimer cette fermeture ?"
          confirmLabel="Supprimer la fermeture"
          keepLabel="Garder la fermeture"
          busy={busy}
          error={error}
          onConfirm={remove}
          onClose={() => {
            setConfirming(false);
            setError(undefined);
          }}
        >
          <Paragraph>
            {period} · {fermeture.activite ?? 'Tout le centre'}
          </Paragraph>
          <Paragraph>
            Les séances annulées par cette fermeture reviennent au planning. Les inscrits ont déjà reçu l'annulation et leur
            séance : ils ne sont pas réinscrits et peuvent réserver à nouveau.
          </Paragraph>
        </ConfirmDialog>
      )}
      {error !== undefined && !confirming && (
        <Text role="alert" style={styles.error}>
          {error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  picker: {
    zIndex: 1,
  },
  actions: {
    flexDirection: 'row',
    paddingTop: space.xs,
  },
  columns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    gap: space.xxxl,
  },
  form: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 420,
    maxWidth: 620,
    gap: space.xl,
  },
  period: {
    padding: space.l,
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.primary,
    backgroundColor: colors.surfaceAlt,
  },
  submit: {
    maxWidth: 340,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xl,
  },
  cell: {
    flexGrow: 1,
    flexBasis: 240,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
  done: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.primary,
  },
  list: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 320,
    maxWidth: 520,
  },
  listTitle: {
    paddingBottom: space.m,
    fontFamily: fonts.extrabold,
    fontSize: 17,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  item: {
    gap: space.xs,
    paddingVertical: space.l,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  dates: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.text,
  },
  motif: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
});
