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

type Creneau = {
  id: number;
  jourSemaine: number;
  heureDebut: string;
  joursAvantLimite: number;
  heureLimite: string;
  actif: boolean;
};

type Activite = {
  id: number;
  nom: string;
  description: string | null;
  capacite: number;
  dureeMinutes: number;
  actif: boolean;
  creneaux: Creneau[];
};

const days = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const dayChoices = days.map((label, index) => ({ key: index + 1, label: label.slice(0, 3) }));
const delayChoices = [
  { key: 0, label: 'Le jour même' },
  { key: 1, label: 'La veille' },
  { key: 2, label: '2 jours avant' },
];

// "18:30:00" from the API, shown "18h30".
function showTime(time: string): string {
  return time.slice(0, 5).replace(':', 'h');
}

// Accepts "18:30" or "18h30"; null when it is not a time.
function parseTime(text: string): string | null {
  const match = /^(\d{1,2})\s*[:hH]\s*(\d{2})$/.exec(text.trim());
  if (match === null) return null;
  const [hours, minutes] = [Number(match[1]), Number(match[2])];
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, '0')}:${match[2]}:00`;
}

function deadlineLabel(creneau: Pick<Creneau, 'joursAvantLimite' | 'heureLimite'>): string {
  const when =
    creneau.joursAvantLimite === 0 ? 'le jour même' : creneau.joursAvantLimite === 1 ? 'la veille' : `${creneau.joursAvantLimite} jours avant`;
  return `Annulation jusqu'à ${showTime(creneau.heureLimite)} ${when}`;
}

// B6 (UC20): the admin manages activities and their weekly slots.
export default function Activites() {
  const [activites, setActivites] = useState<Activite[]>();
  const [loadError, setLoadError] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reload = () => setAttempt((count) => count + 1);

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<Activite[]>('/activites', { signal: controller.signal }).then(
        (data) => {
          setActivites(data);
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
    <StaffLayout active="activites">
      <View style={styles.heading}>
        <Title>Activités</Title>
        <Paragraph>
          Les changements s'appliquent aussi aux séances déjà planifiées. Une séance avec des inscrits n'est jamais retirée :
          annulez-la depuis son écran pour prévenir les inscrits.
        </Paragraph>
      </View>

      {creating ? (
        <ActiviteForm
          title="Nouvelle activité"
          onCancel={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            reload();
          }}
        />
      ) : (
        <View style={styles.newButton}>
          <Button label="Nouvelle activité" variant="secondary" onPress={() => setCreating(true)} />
        </View>
      )}

      {activites === undefined ? (
        loadError === undefined ? (
          <Paragraph>Chargement…</Paragraph>
        ) : (
          <Text role="alert" style={styles.error}>
            {loadError}
          </Text>
        )
      ) : (
        activites.map((activite) => <ActiviteCard key={activite.id} activite={activite} onChanged={reload} />)
      )}
    </StaffLayout>
  );
}

function ActiviteCard({ activite, onChanged }: { activite: Activite; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string>();

  const toggle = async () => {
    setError(undefined);
    try {
      await api(`/activites/${activite.id}`, { method: 'PUT', body: { ...activite, actif: !activite.actif } });
      onChanged();
    } catch (failure) {
      setError((failure as ApiError).message);
    }
  };

  return (
    <View style={styles.card}>
      {editing ? (
        <ActiviteForm
          title={`Modifier ${activite.nom}`}
          activite={activite}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            onChanged();
          }}
        />
      ) : (
        <View style={styles.cardHeading}>
          <Tag label={activite.actif ? 'Active' : 'Arrêtée'} tone={activite.actif ? 'accent' : 'neutral'} />
          <Text role="heading" style={styles.cardTitle}>
            {activite.nom}
          </Text>
          <Text style={styles.small}>
            {activite.capacite} places · {activite.dureeMinutes} min
            {activite.description !== null && ` · ${activite.description}`}
          </Text>
          <View style={styles.actions}>
            <LinkButton label="Modifier l'activité" onPress={() => setEditing(true)} />
            <LinkButton label={activite.actif ? "Arrêter l'activité" : "Reprendre l'activité"} onPress={toggle} />
          </View>
          {error !== undefined && (
            <Text role="alert" style={styles.error}>
              {error}
            </Text>
          )}
        </View>
      )}

      <View style={styles.slots}>
        <Text style={styles.slotsTitle}>Créneaux de la semaine</Text>
        {activite.creneaux.length === 0 && <Paragraph>Aucun créneau.</Paragraph>}
        {activite.creneaux.map((creneau) => (
          <CreneauRow key={creneau.id} creneau={creneau} onChanged={onChanged} />
        ))}
        {adding ? (
          <CreneauForm
            activiteId={activite.id}
            onCancel={() => setAdding(false)}
            onSaved={() => {
              setAdding(false);
              onChanged();
            }}
          />
        ) : (
          <LinkButton label="Ajouter un créneau" onPress={() => setAdding(true)} />
        )}
      </View>
    </View>
  );
}

function ActiviteForm({
  title,
  activite,
  onCancel,
  onSaved,
}: {
  title: string;
  activite?: Activite;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [nom, setNom] = useState(activite?.nom ?? '');
  const [description, setDescription] = useState(activite?.description ?? '');
  const [capacite, setCapacite] = useState(String(activite?.capacite ?? 16));
  const [duree, setDuree] = useState(String(activite?.dureeMinutes ?? 45));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [sending, setSending] = useState(false);

  const save = async () => {
    const found: Record<string, string> = {};
    const places = Number(capacite);
    const minutes = Number(duree);
    if (nom.trim() === '') found.nom = "Indiquez le nom de l'activité.";
    if (!Number.isInteger(places) || places < 1 || places > 100) found.capacite = 'Entre 1 et 100 places.';
    if (!Number.isInteger(minutes) || minutes < 15 || minutes > 240) found.duree = 'Entre 15 et 240 minutes.';
    setErrors(found);
    setFormError(undefined);
    if (Object.keys(found).length > 0) return;

    setSending(true);
    const body = { nom: nom.trim(), description: description.trim(), capacite: places, dureeMinutes: minutes, actif: activite?.actif ?? true };
    try {
      if (activite === undefined) await api('/activites', { method: 'POST', body });
      else await api(`/activites/${activite.id}`, { method: 'PUT', body });
      onSaved();
    } catch (failure) {
      const apiError = failure as ApiError;
      if (apiError.code === 'name_taken') setErrors({ nom: apiError.message });
      else setFormError(apiError.message);
      setSending(false);
    }
  };

  return (
    <View style={styles.form}>
      <Text role="heading" style={styles.formTitle}>
        {title}
      </Text>
      <TextField label="Nom" value={nom} onChangeText={setNom} maxLength={60} error={errors.nom} />
      <TextField label="Description (facultatif)" value={description} onChangeText={setDescription} maxLength={500} />
      <View style={styles.row}>
        <View style={styles.cell}>
          <TextField label="Places par séance" value={capacite} onChangeText={setCapacite} keyboardType="number-pad" error={errors.capacite} />
        </View>
        <View style={styles.cell}>
          <TextField label="Durée (minutes)" value={duree} onChangeText={setDuree} keyboardType="number-pad" error={errors.duree} />
        </View>
      </View>
      {formError !== undefined && (
        <Text role="alert" style={styles.error}>
          {formError}
        </Text>
      )}
      <View style={styles.row}>
        <View style={styles.cell}>
          <Button label="Enregistrer" loading={sending} onPress={save} />
        </View>
        <View style={[styles.cell, styles.cancel]}>
          <LinkButton label="Annuler" onPress={onCancel} />
        </View>
      </View>
    </View>
  );
}

function CreneauRow({ creneau, onChanged }: { creneau: Creneau; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string>();

  const toggle = async () => {
    setError(undefined);
    try {
      await api(`/creneaux/${creneau.id}`, {
        method: 'PUT',
        body: { joursAvantLimite: creneau.joursAvantLimite, heureLimite: creneau.heureLimite, actif: !creneau.actif },
      });
      onChanged();
    } catch (failure) {
      setError((failure as ApiError).message);
    }
  };

  if (editing) {
    return (
      <DeadlineForm
        creneau={creneau}
        onCancel={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          onChanged();
        }}
      />
    );
  }

  return (
    <View style={styles.slot}>
      <View style={styles.slotText}>
        <Text style={[styles.slotTime, !creneau.actif && styles.slotStopped]}>
          {days[creneau.jourSemaine - 1]} · {showTime(creneau.heureDebut)}
        </Text>
        <Text style={styles.small}>{deadlineLabel(creneau)}</Text>
        {error !== undefined && (
          <Text role="alert" style={styles.error}>
            {error}
          </Text>
        )}
      </View>
      {!creneau.actif && <Tag label="Arrêté" tone="neutral" />}
      <View style={styles.actions}>
        {creneau.actif && <LinkButton label="Modifier le délai" onPress={() => setEditing(true)} />}
        <LinkButton label={creneau.actif ? 'Arrêter' : 'Reprendre'} onPress={toggle} />
      </View>
    </View>
  );
}

function DeadlineForm({ creneau, onCancel, onSaved }: { creneau: Creneau; onCancel: () => void; onSaved: () => void }) {
  const [joursAvant, setJoursAvant] = useState(creneau.joursAvantLimite);
  const [heure, setHeure] = useState(showTime(creneau.heureLimite));
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);

  const save = async () => {
    const heureLimite = parseTime(heure);
    if (heureLimite === null) {
      setError('Indiquez une heure, par exemple 12h00.');
      return;
    }
    setSending(true);
    setError(undefined);
    try {
      await api(`/creneaux/${creneau.id}`, { method: 'PUT', body: { joursAvantLimite: joursAvant, heureLimite, actif: true } });
      onSaved();
    } catch (failure) {
      setError((failure as ApiError).message);
      setSending(false);
    }
  };

  return (
    <View style={styles.form}>
      <Text role="heading" style={styles.formTitle}>
        {days[creneau.jourSemaine - 1]} · {showTime(creneau.heureDebut)}
      </Text>
      <Choices label="Annulation possible jusqu'à" choices={delayChoices} value={joursAvant} onChange={setJoursAvant} />
      <TextField label="Heure limite" value={heure} onChangeText={setHeure} placeholder="12h00" error={error} />
      <View style={styles.row}>
        <View style={styles.cell}>
          <Button label="Enregistrer le délai" loading={sending} onPress={save} />
        </View>
        <View style={[styles.cell, styles.cancel]}>
          <LinkButton label="Annuler" onPress={onCancel} />
        </View>
      </View>
    </View>
  );
}

function CreneauForm({ activiteId, onCancel, onSaved }: { activiteId: number; onCancel: () => void; onSaved: () => void }) {
  const [jour, setJour] = useState<number>();
  const [debut, setDebut] = useState('');
  const [joursAvant, setJoursAvant] = useState(1);
  const [limite, setLimite] = useState('20h00');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [sending, setSending] = useState(false);

  const save = async () => {
    const found: Record<string, string> = {};
    const heureDebut = parseTime(debut);
    const heureLimite = parseTime(limite);
    if (jour === undefined) found.jour = 'Choisissez le jour.';
    if (heureDebut === null) found.debut = 'Indiquez une heure, par exemple 18h30.';
    if (heureLimite === null) found.limite = 'Indiquez une heure, par exemple 20h00.';
    setErrors(found);
    setFormError(undefined);
    if (Object.keys(found).length > 0) return;

    setSending(true);
    try {
      await api(`/activites/${activiteId}/creneaux`, {
        method: 'POST',
        body: { jourSemaine: jour, heureDebut, joursAvantLimite: joursAvant, heureLimite },
      });
      onSaved();
    } catch (failure) {
      setFormError((failure as ApiError).message);
      setSending(false);
    }
  };

  return (
    <View style={styles.form}>
      <Text role="heading" style={styles.formTitle}>
        Nouveau créneau
      </Text>
      <Choices label="Jour" choices={dayChoices} value={jour} onChange={setJour} error={errors.jour} />
      <TextField label="Heure de début" value={debut} onChangeText={setDebut} placeholder="18h30" error={errors.debut} />
      <Choices label="Annulation possible jusqu'à" choices={delayChoices} value={joursAvant} onChange={setJoursAvant} />
      <TextField label="Heure limite" value={limite} onChangeText={setLimite} placeholder="20h00" error={errors.limite} />
      {formError !== undefined && (
        <Text role="alert" style={styles.error}>
          {formError}
        </Text>
      )}
      <View style={styles.row}>
        <View style={styles.cell}>
          <Button label="Ajouter le créneau" loading={sending} onPress={save} />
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
  card: {
    maxWidth: 720,
    gap: space.l,
    padding: space.xl,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  cardHeading: {
    gap: space.s,
  },
  cardTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 20,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: space.xl,
  },
  slots: {
    gap: space.s,
    paddingTop: space.l,
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
  },
  slotsTitle: {
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  slot: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.s,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  slotText: {
    flexGrow: 1,
    flexBasis: 220,
    gap: space.xs,
  },
  slotTime: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.text,
  },
  slotStopped: {
    color: colors.muted,
  },
  form: {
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
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.l,
  },
  cell: {
    flexGrow: 1,
    flexBasis: 200,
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
