import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { Button } from '../../components/Button';
import { LinkButton } from '../../components/LinkButton';
import { Paragraph } from '../../components/Paragraph';
import { StaffLayout } from '../../components/StaffLayout';
import { Tag } from '../../components/Tag';
import { TextField } from '../../components/TextField';
import { Title } from '../../components/Title';
import { colors, fonts, sizes, space } from '../../theme';

type ActiviteChoix = { id: number; nom: string; actif: boolean };

type Formule = {
  id: number;
  activiteId: number;
  activite: string;
  nom: string;
  nbSeances: number | null;
  validiteSemaines: number;
  prix: number;
  estEssai: boolean;
  valableDes: string;
  actif: boolean;
  vendus: number;
};

type Tarifs = { activites: ActiviteChoix[]; formules: Formule[] };

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

const euros = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });

function describe(formule: Formule): string {
  const seances = formule.nbSeances === null ? 'Séances illimitées' : plural(formule.nbSeances, 'séance', 'séances');
  return `${seances} · valable ${plural(formule.validiteSemaines, 'semaine', 'semaines')} · ${euros.format(formule.prix)}`;
}

// B7 (UC21): the admin manages the price list. A sold formula is archived, never changed.
export default function Formules() {
  const [tarifs, setTarifs] = useState<Tarifs>();
  const [loadError, setLoadError] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reload = () => setAttempt((count) => count + 1);

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<Tarifs>('/formules/toutes', { signal: controller.signal }).then(
        (data) => {
          setTarifs(data);
          setLoadError(undefined);
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setLoadError(failure.message);
        },
      );
      return () => controller.abort();
    }, [attempt]),
  );

  return (
    <StaffLayout active="formules">
      <View style={styles.heading}>
        <Title>Formules</Title>
        <Paragraph>
          Une formule déjà vendue ne se modifie plus : archivez-la et créez-en une nouvelle. Les abonnements déjà vendus la
          gardent.
        </Paragraph>
      </View>

      {tarifs === undefined ? (
        loadError === undefined ? (
          <Paragraph>Chargement…</Paragraph>
        ) : (
          <Text role="alert" style={styles.error}>
            {loadError}
          </Text>
        )
      ) : (
        <>
          {creating ? (
            <FormuleForm
              title="Nouvelle formule"
              activites={tarifs.activites}
              onCancel={() => setCreating(false)}
              onSaved={() => {
                setCreating(false);
                reload();
              }}
            />
          ) : (
            <View style={styles.newButton}>
              <Button label="Nouvelle formule" variant="secondary" onPress={() => setCreating(true)} />
            </View>
          )}
          {tarifs.activites
            .filter((activite) => tarifs.formules.some((formule) => formule.activiteId === activite.id))
            .map((activite) => (
              <View key={activite.id} style={styles.group}>
                <Text role="heading" style={styles.groupTitle}>
                  {activite.nom}
                </Text>
                {tarifs.formules
                  .filter((formule) => formule.activiteId === activite.id)
                  .map((formule) => (
                    <FormuleRow key={formule.id} formule={formule} activites={tarifs.activites} onChanged={reload} />
                  ))}
              </View>
            ))}
        </>
      )}
    </StaffLayout>
  );
}

function FormuleRow({
  formule,
  activites,
  onChanged,
}: {
  formule: Formule;
  activites: ActiviteChoix[];
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string>();

  const toggle = async () => {
    setError(undefined);
    try {
      await api(`/formules/${formule.id}/actif`, { method: 'PUT', body: { actif: !formule.actif } });
      onChanged();
    } catch (failure) {
      setError((failure as ApiError).message);
    }
  };

  if (editing) {
    return (
      <FormuleForm
        title={`Modifier ${formule.nom}`}
        activites={activites}
        formule={formule}
        onCancel={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          onChanged();
        }}
      />
    );
  }

  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, !formule.actif && styles.archived]}>{formule.nom}</Text>
        <Text style={styles.small}>{describe(formule)}</Text>
        <Text style={styles.small}>
          {formule.vendus === 0 ? 'Jamais vendue' : `Vendue ${formule.vendus} fois`}
        </Text>
        {error !== undefined && (
          <Text role="alert" style={styles.error}>
            {error}
          </Text>
        )}
      </View>
      <View style={styles.tags}>
        {formule.estEssai && <Tag label="Essai" tone="soft" />}
        {!formule.actif && <Tag label="Archivée" tone="neutral" />}
      </View>
      <View style={styles.actions}>
        {formule.vendus === 0 && <LinkButton label="Modifier" onPress={() => setEditing(true)} />}
        <LinkButton label={formule.actif ? 'Archiver' : 'Remettre en vente'} onPress={toggle} />
      </View>
    </View>
  );
}

function FormuleForm({
  title,
  activites,
  formule,
  onCancel,
  onSaved,
}: {
  title: string;
  activites: ActiviteChoix[];
  formule?: Formule;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [activiteId, setActiviteId] = useState(formule?.activiteId);
  const [nom, setNom] = useState(formule?.nom ?? '');
  const [illimite, setIllimite] = useState(formule !== undefined && formule.nbSeances === null ? 1 : 0);
  const [nbSeances, setNbSeances] = useState(formule?.nbSeances?.toString() ?? '');
  const [validite, setValidite] = useState(formule?.validiteSemaines.toString() ?? '');
  const [prix, setPrix] = useState(formule?.prix.toString().replace('.', ',') ?? '');
  const [essai, setEssai] = useState(formule?.estEssai ? 1 : 0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [sending, setSending] = useState(false);

  const save = async () => {
    const found: Record<string, string> = {};
    const seances = Number(nbSeances);
    const semaines = Number(validite);
    const euros = Number(prix.trim().replace(',', '.'));
    if (activiteId === undefined) found.activite = "Choisissez l'activité.";
    if (nom.trim() === '') found.nom = 'Indiquez le nom, par exemple « 10 séances ».';
    if (illimite === 0 && (!Number.isInteger(seances) || seances < 1 || seances > 500))
      found.nbSeances = 'Entre 1 et 500 séances.';
    if (!Number.isInteger(semaines) || semaines < 1 || semaines > 156) found.validite = 'Entre 1 et 156 semaines.';
    if (prix.trim() === '' || Number.isNaN(euros) || euros < 0.5 || euros > 10000) found.prix = 'Indiquez un prix d\'au moins 0,50 €, par exemple 120 ou 12,50.';
    setErrors(found);
    setFormError(undefined);
    if (Object.keys(found).length > 0) return;

    setSending(true);
    const body = {
      activiteId,
      nom: nom.trim(),
      nbSeances: illimite === 1 ? null : seances,
      validiteSemaines: semaines,
      prix: Math.round(euros * 100) / 100,
      estEssai: essai === 1,
    };
    try {
      if (formule === undefined) await api('/formules', { method: 'POST', body });
      else await api(`/formules/${formule.id}`, { method: 'PUT', body });
      onSaved();
    } catch (failure) {
      setFormError((failure as ApiError).message);
      setSending(false);
    }
  };

  return (
    <View style={styles.form}>
      <Text role="heading" style={styles.formTitle}>
        {title}
      </Text>
      <Choices
        label="Activité"
        choices={activites.filter((activite) => activite.actif || activite.id === formule?.activiteId).map((activite) => ({ key: activite.id, label: activite.nom }))}
        value={activiteId}
        onChange={setActiviteId}
        error={errors.activite}
      />
      <TextField label="Nom" value={nom} onChangeText={setNom} maxLength={80} placeholder="10 séances" error={errors.nom} />
      <Choices
        label="Nombre de séances"
        choices={[
          { key: 0, label: 'Nombre fixe' },
          { key: 1, label: 'Illimité' },
        ]}
        value={illimite}
        onChange={setIllimite}
      />
      <View style={styles.fields}>
        {illimite === 0 && (
          <View style={styles.cell}>
            <TextField label="Séances" value={nbSeances} onChangeText={setNbSeances} keyboardType="number-pad" error={errors.nbSeances} />
          </View>
        )}
        <View style={styles.cell}>
          <TextField label="Validité (semaines)" value={validite} onChangeText={setValidite} keyboardType="number-pad" error={errors.validite} />
        </View>
        <View style={styles.cell}>
          <TextField label="Prix (€)" value={prix} onChangeText={setPrix} keyboardType="decimal-pad" error={errors.prix} />
        </View>
      </View>
      <Choices
        label="Séance d'essai (une seule par client)"
        choices={[
          { key: 0, label: 'Non' },
          { key: 1, label: 'Oui' },
        ]}
        value={essai}
        onChange={setEssai}
      />
      {formError !== undefined && (
        <Text role="alert" style={styles.error}>
          {formError}
        </Text>
      )}
      <View style={styles.fields}>
        <View style={styles.cell}>
          <Button label="Enregistrer la formule" loading={sending} onPress={save} />
        </View>
        <View style={[styles.cell, styles.cancel]}>
          <LinkButton label="Annuler" onPress={onCancel} />
        </View>
      </View>
    </View>
  );
}

function Choices({
  label,
  choices,
  value,
  onChange,
  error,
}: {
  label: string;
  choices: { key: number; label: string }[];
  value: number | undefined;
  onChange: (value: number) => void;
  error?: string;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View role="radiogroup" accessibilityLabel={label} style={styles.choices}>
        {choices.map((choice) => {
          const checked = choice.key === value;
          return (
            <Pressable
              key={choice.key}
              accessibilityRole="radio"
              aria-checked={checked}
              onPress={() => onChange(choice.key)}
              style={[styles.choice, checked && styles.choiceChecked]}
            >
              <Text style={[styles.choiceLabel, checked && styles.choiceLabelChecked]}>{choice.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {error !== undefined && (
        <Text role="alert" style={styles.error}>
          {error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: {
    maxWidth: 720,
    gap: space.m,
  },
  newButton: {
    width: '100%',
    maxWidth: 340,
  },
  group: {
    maxWidth: 720,
    gap: space.s,
  },
  groupTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 20,
    textTransform: 'uppercase',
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
  archived: {
    color: colors.muted,
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  tags: {
    flexDirection: 'row',
    gap: space.s,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: space.xl,
  },
  form: {
    maxWidth: 720,
    gap: space.l,
    padding: space.l,
    backgroundColor: colors.surfaceAlt,
  },
  formTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 15,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  fields: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.l,
  },
  cell: {
    flexGrow: 1,
    flexBasis: 180,
  },
  cancel: {
    justifyContent: 'center',
  },
  field: {
    gap: space.s,
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
  },
  choices: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.s,
  },
  choice: {
    minHeight: sizes.touch,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  choiceChecked: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  choiceLabel: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
  },
  choiceLabelChecked: {
    color: colors.surface,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
});
