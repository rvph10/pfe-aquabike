import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { colors, fonts, space } from '../theme';
import { centsOf, formatAmount } from '../utils/prices';
import { Button } from './Button';
import { Choices } from './Choices';
import { LinkButton } from './LinkButton';
import { MoneyField } from './MoneyField';
import { NumberField } from './NumberField';
import { TextField } from './TextField';

export type ActiviteChoix = { id: number; nom: string; actif: boolean };

export type Formule = {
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

export function FormuleForm({
  title,
  activites = [],
  formule,
  activite,
  onCancel,
  onSaved,
}: {
  // Left out in a dialog, which shows its own title.
  title?: string;
  activites?: ActiviteChoix[];
  formule?: Formule;
  // Set when the formula is created for one activity only: the activity is not asked.
  activite?: { id: number; nom: string };
  onCancel: () => void;
  onSaved: (activiteId: number) => void;
}) {
  const [activiteId, setActiviteId] = useState(formule?.activiteId ?? activite?.id);
  const [nom, setNom] = useState(formule?.nom ?? '');
  // A new pass is named after its sessions and validity until the admin types a name of their own.
  const [nameTyped, setNameTyped] = useState(formule !== undefined);
  const [illimite, setIllimite] = useState(formule !== undefined && formule.nbSeances === null ? 1 : 0);
  const [nbSeances, setNbSeances] = useState(formule?.nbSeances?.toString() ?? '');
  const [validite, setValidite] = useState(formule?.validiteSemaines.toString() ?? '');
  const [prix, setPrix] = useState(formule === undefined ? '' : formatAmount(Math.round(formule.prix * 100)));
  const [essai, setEssai] = useState(formule?.estEssai ? 1 : 0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [sending, setSending] = useState(false);

  const suggested = suggestName(illimite === 1 ? null : Number(nbSeances), Number(validite));

  const save = async () => {
    if (sending) return;
    const found: Record<string, string> = {};
    const seances = Number(nbSeances);
    const semaines = Number(validite);
    const cents = centsOf(prix);
    const name = nameTyped ? nom.trim() : suggested;
    if (activiteId === undefined) found.activite = "Choisissez l'activité.";
    if (name === '') found.nom = 'Indiquez le nom, par exemple « 10 séances · 12 semaines ».';
    if (illimite === 0 && (!Number.isInteger(seances) || seances < 1 || seances > 500))
      found.nbSeances = 'Entre 1 et 500 séances.';
    if (!Number.isInteger(semaines) || semaines < 1 || semaines > 156) found.validite = 'Entre 1 et 156 semaines.';
    if (cents === null || cents < 50 || cents > 1_000_000) found.prix = 'Indiquez un prix de 0,50 à 10 000 €, par exemple 120 ou 12,50.';
    setErrors(found);
    setFormError(undefined);
    if (Object.keys(found).length > 0 || activiteId === undefined || cents === null) return;

    setSending(true);
    const body = {
      activiteId,
      nom: name,
      nbSeances: illimite === 1 ? null : seances,
      validiteSemaines: semaines,
      prix: cents / 100,
      estEssai: essai === 1,
    };
    try {
      if (formule === undefined) await api('/formules', { method: 'POST', body });
      else await api(`/formules/${formule.id}`, { method: 'PUT', body });
      onSaved(activiteId);
    } catch (failure) {
      setFormError((failure as ApiError).message);
      setSending(false);
    }
  };

  return (
    <View style={styles.form}>
      {title !== undefined && (
        <Text role="heading" style={styles.formTitle}>
          {title}
        </Text>
      )}
      {activite === undefined && (
        <Choices
          label="Activité"
          choices={activites.filter((choice) => choice.actif || choice.id === formule?.activiteId).map((choice) => ({ key: choice.id, label: choice.nom }))}
          value={activiteId}
          onChange={setActiviteId}
          error={errors.activite}
        />
      )}
      <TextField
        label="Nom"
        value={nameTyped ? nom : suggested}
        onChangeText={(text) => {
          setNameTyped(true);
          setNom(text);
        }}
        maxLength={80}
        placeholder="Rempli d'après les séances et la validité"
        onSubmitEditing={save}
        error={errors.nom}
      />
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
            <NumberField
              label="Séances"
              value={nbSeances}
              onChange={setNbSeances}
              min={1}
              max={500}
              unit="séances"
              onSubmitEditing={save}
              error={errors.nbSeances}
            />
          </View>
        )}
        <View style={styles.cell}>
          <NumberField
            label="Validité"
            value={validite}
            onChange={setValidite}
            min={1}
            max={156}
            unit="semaines"
            hint={aboutMonths(Number(validite))}
            onSubmitEditing={save}
            error={errors.validite}
          />
        </View>
        <View style={styles.cell}>
          <MoneyField label="Prix" value={prix} onChange={setPrix} onSubmitEditing={save} error={errors.prix} />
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

// "20 séances · 17 semaines": the name says the same validity as the card, '' until both are known.
function suggestName(seances: number | null, semaines: number): string {
  if (semaines < 1 || (seances !== null && seances < 1)) return '';
  const weeks = `${semaines} ${semaines === 1 ? 'semaine' : 'semaines'}`;
  return seances === null ? `Illimité · ${weeks}` : `${seances} ${seances === 1 ? 'séance' : 'séances'} · ${weeks}`;
}

// The validity in the unit clients think in, from 4 weeks: 17 weeks is "soit environ 4 mois".
function aboutMonths(weeks: number): string | undefined {
  if (weeks < 4) return undefined;
  const months = Math.round((weeks * 7) / 30.44);
  if (months % 12 === 0) return `soit environ ${months / 12} ${months === 12 ? 'an' : 'ans'}`;
  return `soit environ ${months} mois`;
}

const styles = StyleSheet.create({
  form: {
    gap: space.l,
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
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
});
