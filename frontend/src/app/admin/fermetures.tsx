import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { Button } from '../../components/Button';
import { DateField } from '../../components/DateField';
import { Paragraph } from '../../components/Paragraph';
import { StaffLayout } from '../../components/StaffLayout';
import { TextField } from '../../components/TextField';
import { Title } from '../../components/Title';
import { colors, fonts, sizes, space } from '../../theme';
import { Day, formatLongDay, formatRange, today } from '../../utils/dates';

type Fermeture = {
  id: number;
  dateDebut: Day;
  dateFin: Day;
  motif: string | null;
};

type Created = {
  id: number;
  seancesAnnulees: number;
  inscritsPrevenus: number;
};

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

// B5 (UC23): the admin closes the centre for a period. Sessions already planned on it are cancelled.
export default function Fermetures() {
  const [fermetures, setFermetures] = useState<Fermeture[]>();
  const [loadError, setLoadError] = useState<string>();
  const [debut, setDebut] = useState<Day | null>(null);
  const [fin, setFin] = useState<Day | null>(null);
  const [motif, setMotif] = useState('');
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

  async function submit() {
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
        body: { dateDebut: debut, dateFin: fin, motif: motif.trim() },
      });
      setDone(
        created.seancesAnnulees === 0
          ? "Fermeture enregistrée. Aucune séance n'était prévue sur la période."
          : `Fermeture enregistrée. ${plural(created.seancesAnnulees, 'séance annulée', 'séances annulées')}, ${plural(created.inscritsPrevenus, 'inscrit prévenu', 'inscrits prévenus')} par email.`,
      );
      setDebut(null);
      setFin(null);
      setMotif('');
      setAttempt((count) => count + 1);
    } catch (failure) {
      setFormError((failure as ApiError).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <StaffLayout active="fermetures">
      <View style={styles.heading}>
        <Title>Fermetures</Title>
        <Paragraph>
          Aucune séance n'est prévue pendant une fermeture. Les séances déjà planifiées sur la période sont annulées et les inscrits
          reçoivent un email. Leurs séances leur sont rendues.
        </Paragraph>
      </View>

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
        <TextField label="Motif" value={motif} onChangeText={setMotif} maxLength={120} error={errors.motif} />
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
        <View style={styles.row}>
          <View style={styles.cell}>
            <Button label="Enregistrer la fermeture" loading={sending} onPress={submit} />
          </View>
          <View style={styles.cell} />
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
            <View key={fermeture.id} style={styles.item}>
              <Text style={styles.dates}>
                {fermeture.dateDebut === fermeture.dateFin
                  ? formatLongDay(fermeture.dateDebut)
                  : formatRange(fermeture.dateDebut, fermeture.dateFin)}
              </Text>
              {fermeture.motif !== null && <Text style={styles.motif}>{fermeture.motif}</Text>}
            </View>
          ))
        )}
      </View>
    </StaffLayout>
  );
}

const styles = StyleSheet.create({
  heading: {
    maxWidth: 720,
    gap: space.m,
  },
  form: {
    maxWidth: 720,
    gap: space.xl,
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
    maxWidth: 720,
    paddingTop: space.xl,
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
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
