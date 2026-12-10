import { useFocusEffect, useRouter } from 'expo-router';
import { ReactNode, useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { Button } from '../../components/Button';
import { Choices } from '../../components/Choices';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { FormuleForm } from '../../components/FormuleForm';
import { LinkButton } from '../../components/LinkButton';
import { NumberField } from '../../components/NumberField';
import { PageHeader } from '../../components/PageHeader';
import { Paragraph } from '../../components/Paragraph';
import { SettingsTabs } from '../../components/SettingsTabs';
import { StaffLayout } from '../../components/StaffLayout';
import { Tag } from '../../components/Tag';
import { TextField } from '../../components/TextField';
import { TimeField } from '../../components/TimeField';
import { isActive } from '../../components/isActive';
import { colors, fonts, sizes, space } from '../../theme';
import { dayOf, formatLongDay, formatTime } from '../../utils/dates';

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
  formulesEnVente: number;
  creneaux: Creneau[];
};

const days = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

// Below this width the slot panel goes under the week instead of beside it.
const SIDE_PANEL = 1200;
const dayChoices = days.map((label, index) => ({ key: index + 1, label: label.slice(0, 3) }));
// The usual lengths of a class; "Autre" (key 0) opens a number field.
const DURATIONS = [30, 45, 60, 90];
const durationChoices = [...DURATIONS.map((minutes) => ({ key: minutes, label: `${minutes} min` })), { key: 0, label: 'Autre' }];

const delayChoices = [
  { key: 0, label: 'Le jour même' },
  { key: 1, label: 'La veille' },
  { key: 2, label: '2 jours avant' },
];

// "18:30:00" from the API, shown "18h30".
function showTime(time: string): string {
  return time.slice(0, 5).replace(':', 'h');
}

function dayBefore(jours: number): string {
  return jours === 0 ? 'le jour même' : jours === 1 ? 'la veille' : `${jours} jours avant`;
}

function deadlineLabel(creneau: Pick<Creneau, 'joursAvantLimite' | 'heureLimite'>): string {
  return `Annulation jusqu'à ${showTime(creneau.heureLimite)} ${dayBefore(creneau.joursAvantLimite)}`;
}

// The rule being typed, in the words the client will read. `heure` is "20:00" from the time field.
function DeadlinePreview({ jours, heure }: { jours: number; heure: string }) {
  if (heure === '') return null;
  return <Text style={styles.small}>{`Les clients pourront annuler gratuitement jusqu'à ${dayBefore(jours)} à ${showTime(heure)}.`}</Text>;
}

// B6 (UC20): the admin manages activities and their weekly slots.
// From this width the activities are listed beside the one open.
const LIST_BESIDE = 1100;

export default function Activites() {
  const { width } = useWindowDimensions();
  const beside = width >= LIST_BESIDE;
  const [activites, setActivites] = useState<Activite[]>();
  const [loadError, setLoadError] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [chosenId, setChosenId] = useState<number>();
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

  // Activities in preparation first: they still need the admin.
  const sorted = activites === undefined ? [] : [...activites].sort((a, b) => Number(a.actif) - Number(b.actif));
  const shown = sorted.find((activite) => activite.id === chosenId) ?? sorted[0];

  return (
    <StaffLayout active="reglages">
      <SettingsTabs active="activites" />
      <PageHeader
        title="Activités"
        action={creating ? undefined : <Button label="Nouvelle activité" onPress={() => setCreating(true)} />}
      >
        <Paragraph>
          Les changements s'appliquent aussi aux séances déjà planifiées. Une séance avec des inscrits n'est jamais retirée :
          annulez-la depuis son écran pour prévenir les inscrits.
        </Paragraph>
      </PageHeader>

      {creating && (
        <View style={styles.creating}>
          <Paragraph>
            L'activité reste hors ligne pendant sa préparation. Ajoutez ensuite ses formules et ses créneaux, puis mettez-la
            en ligne.
          </Paragraph>
          <ActiviteForm
            title="Étape 1 · Nouvelle activité"
            onCancel={() => setCreating(false)}
            onSaved={() => {
              setCreating(false);
              setChosenId(undefined);
              reload();
            }}
          />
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
      ) : shown === undefined ? (
        <Paragraph>Aucune activité.</Paragraph>
      ) : (
        <View style={[styles.layout, beside && styles.layoutBeside]}>
          <View role="list" style={[styles.list, beside && styles.listBeside]}>
            {sorted.map((activite, index) => {
              const current = activite.id === shown.id;
              const slots = activite.creneaux.filter((creneau) => creneau.actif).length;
              return (
                <Pressable
                  key={activite.id}
                  role="listitem"
                  accessibilityRole="button"
                  aria-pressed={current}
                  onPress={() => setChosenId(activite.id)}
                  style={(state) => [styles.item, index > 0 && styles.itemDivider, current ? styles.itemCurrent : isActive(state) && styles.itemHovered]}
                >
                  <View style={styles.itemText}>
                    <Text style={[styles.itemName, current && styles.onPrimary]}>{activite.nom}</Text>
                    <Text style={[styles.small, current && styles.onPrimary]}>
                      {`${slots} ${slots === 1 ? 'créneau' : 'créneaux'} · ${activite.capacite} places`}
                    </Text>
                  </View>
                  <Tag label={activite.actif ? 'En ligne' : 'Hors ligne'} tone={activite.actif ? 'accent' : 'neutral'} />
                </Pressable>
              );
            })}
          </View>
          <View style={styles.detail}>
            <ActiviteCard key={shown.id} activite={shown} onChanged={reload} />
          </View>
        </View>
      )}
    </StaffLayout>
  );
}

function Fact({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.small}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
      {children}
    </View>
  );
}

function ActiviteCard({ activite, onChanged }: { activite: Activite; onChanged: () => void }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addingFormule, setAddingFormule] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const ready = activite.formulesEnVente > 0 && activite.creneaux.some((creneau) => creneau.actif);

  const toggle = async () => {
    if (!activite.actif && !ready) {
      setError(
        activite.formulesEnVente === 0
          ? 'Ajoutez au moins une formule en vente avant de mettre l\'activité en ligne.'
          : 'Ajoutez au moins un créneau avant de mettre l\'activité en ligne.',
      );
      return;
    }
    setError(undefined);
    setBusy(true);
    try {
      await api(`/activites/${activite.id}`, { method: 'PUT', body: { ...activite, actif: !activite.actif } });
      setStopping(false);
      onChanged();
    } catch (failure) {
      setError((failure as ApiError).message);
    } finally {
      setBusy(false);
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
          <Tag label={activite.actif ? 'En ligne' : 'Hors ligne'} tone={activite.actif ? 'accent' : 'neutral'} />
          <Text role="heading" style={styles.cardTitle}>
            {activite.nom}
          </Text>
          {activite.description !== null && <Text style={styles.small}>{activite.description}</Text>}
          <View style={styles.facts}>
            <Fact label="Places par séance" value={String(activite.capacite)} />
            <Fact label="Durée" value={`${activite.dureeMinutes} minutes`} />
            <Fact label="Formules en vente" value={String(activite.formulesEnVente)}>
              <LinkButton label="Voir les formules" onPress={() => router.navigate('/admin/formules')} />
            </Fact>
            <Fact
              label="Pour avoir lieu"
              value="7 inscrits au moins. Contrôle 4 h avant les cours du soir, la veille à 20h00 pour les autres."
            />
          </View>
          <View style={styles.actions}>
            <LinkButton label="Modifier l'activité" onPress={() => setEditing(true)} />
            {activite.actif && (
              <LinkButton
                label="Mettre hors ligne"
                onPress={() => {
                  setError(undefined);
                  setStopping(true);
                }}
              />
            )}
          </View>
          {activite.actif && stopping && (
            <StopConfirm
              path={`/activites/${activite.id}/arret`}
              tag="Mise hors ligne"
              title={`Mettre ${activite.nom} hors ligne ?`}
              confirmLabel="Mettre hors ligne"
              keepLabel="Garder en ligne"
              busy={busy}
              error={error}
              onConfirm={toggle}
              onCancel={() => setStopping(false)}
            />
          )}
          {activite.actif && !stopping && error !== undefined && (
            <Text role="alert" style={styles.error}>
              {error}
            </Text>
          )}
        </View>
      )}

      {!activite.actif && (
        <View style={styles.slots}>
          <Text style={styles.slotsTitle}>Étape 2 · Formules en vente</Text>
          <Paragraph>
            {activite.formulesEnVente === 0
              ? 'Aucune formule en vente.'
              : `${activite.formulesEnVente} ${activite.formulesEnVente === 1 ? 'formule' : 'formules'} en vente. Les formules se modifient dans l'écran Formules.`}
          </Paragraph>
          {addingFormule ? (
            <View style={styles.form}>
              <FormuleForm
                title="Nouvelle formule"
                activite={activite}
                onCancel={() => setAddingFormule(false)}
                onSaved={() => {
                  setAddingFormule(false);
                  onChanged();
                }}
              />
            </View>
          ) : (
            <LinkButton label="Ajouter une formule" onPress={() => setAddingFormule(true)} />
          )}
        </View>
      )}

      <View style={styles.slots}>
        <Text style={styles.slotsTitle}>{activite.actif ? 'Créneaux de la semaine' : 'Étape 3 · Créneaux de la semaine'}</Text>
        <SlotWeek activite={activite} onChanged={onChanged} />
      </View>

      {!activite.actif && (
        <View style={styles.slots}>
          <Paragraph>
            {ready
              ? 'Une fois en ligne, les séances sont planifiées et les clients peuvent réserver.'
              : 'Pour mettre l\'activité en ligne, il faut au moins une formule en vente et un créneau.'}
          </Paragraph>
          <View style={styles.online}>
            <Button label="Mettre en ligne" loading={busy} onPress={toggle} />
          </View>
          {error !== undefined && (
            <Text role="alert" style={styles.error}>
              {error}
            </Text>
          )}
        </View>
      )}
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
  const [otherDuration, setOtherDuration] = useState(activite !== undefined && !DURATIONS.includes(activite.dureeMinutes));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [sending, setSending] = useState(false);

  const save = async () => {
    if (sending) return;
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
      <TextField onSubmitEditing={save} label="Nom" value={nom} onChangeText={setNom} maxLength={60} error={errors.nom} />
      <TextField onSubmitEditing={save} label="Description (facultatif)" value={description} onChangeText={setDescription} maxLength={500} />
      <NumberField
        label="Places par séance"
        value={capacite}
        onChange={setCapacite}
        min={1}
        max={100}
        unit="places"
        onSubmitEditing={save}
        error={errors.capacite}
      />
      <Choices
        label="Durée d'une séance"
        choices={durationChoices}
        value={otherDuration ? 0 : Number(duree)}
        onChange={(minutes) => {
          setOtherDuration(minutes === 0);
          if (minutes !== 0) setDuree(String(minutes));
        }}
        error={otherDuration ? undefined : errors.duree}
      />
      {otherDuration && (
        <NumberField label="Autre durée" value={duree} onChange={setDuree} min={15} max={240} unit="minutes" onSubmitEditing={save} error={errors.duree} />
      )}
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

// The week of an activity, one column per day. A slot opens its panel: deadline, stop or resume.
function SlotWeek({ activite, onChanged }: { activite: Activite; onChanged: () => void }) {
  const { width } = useWindowDimensions();
  const [selectedId, setSelectedId] = useState<number>();
  const [adding, setAdding] = useState(false);
  const columns = activite.creneaux.some((creneau) => creneau.jourSemaine === 7) ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5, 6];
  const selected = activite.creneaux.find((creneau) => creneau.id === selectedId);

  return (
    <View style={[styles.week, width >= SIDE_PANEL && styles.weekWide]}>
      <View style={styles.weekGrid}>
        <View style={styles.days}>
          {columns.map((day) => (
            <View key={day} style={styles.day}>
              <Text style={styles.dayName}>{days[day - 1].slice(0, 3)}</Text>
              {activite.creneaux
                .filter((creneau) => creneau.jourSemaine === day)
                .sort((a, b) => a.heureDebut.localeCompare(b.heureDebut))
                .map((creneau) => {
                  const chosen = creneau.id === selectedId;
                  return (
                    <Pressable
                      key={creneau.id}
                      accessibilityRole="button"
                      accessibilityLabel={`${days[day - 1]} ${showTime(creneau.heureDebut)}${creneau.actif ? '' : ', arrêté'}`}
                      aria-selected={chosen}
                      onPress={() => {
                        setAdding(false);
                        setSelectedId(creneau.id);
                      }}
                      style={(state) => [
                        styles.slotButton,
                        !creneau.actif && styles.slotButtonStopped,
                        chosen ? styles.slotButtonChosen : isActive(state) && styles.slotButtonHovered,
                      ]}
                    >
                      <Text style={[styles.slotTime, !creneau.actif && styles.slotStopped, chosen && styles.slotTimeChosen]}>
                        {showTime(creneau.heureDebut)}
                      </Text>
                      {!creneau.actif && <Text style={[styles.small, chosen && styles.slotTimeChosen]}>Arrêté</Text>}
                    </Pressable>
                  );
                })}
            </View>
          ))}
        </View>
        {activite.creneaux.length === 0 && <Paragraph>Aucun créneau.</Paragraph>}
        {!adding && (
          <LinkButton
            label="Ajouter un créneau"
            onPress={() => {
              setSelectedId(undefined);
              setAdding(true);
            }}
          />
        )}
      </View>

      <View style={[styles.panel, width >= SIDE_PANEL && styles.panelWide]}>
        {adding ? (
          <CreneauForm
            activiteId={activite.id}
            onCancel={() => setAdding(false)}
            onSaved={() => {
              setAdding(false);
              onChanged();
            }}
          />
        ) : selected === undefined ? (
          <Paragraph>Choisissez un créneau pour modifier son délai d'annulation ou l'arrêter.</Paragraph>
        ) : (
          <SlotPanel
            key={selected.id}
            creneau={selected}
            lastOnline={activite.actif && selected.actif && activite.creneaux.filter((creneau) => creneau.actif).length === 1}
            onChanged={onChanged}
          />
        )}
      </View>
    </View>
  );
}

// `lastOnline`: the only running slot of an online activity. Stopping it takes the activity offline.
function SlotPanel({ creneau, lastOnline, onChanged }: { creneau: Creneau; lastOnline: boolean; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const toggle = async () => {
    setError(undefined);
    setBusy(true);
    try {
      await api(`/creneaux/${creneau.id}`, {
        method: 'PUT',
        body: { joursAvantLimite: creneau.joursAvantLimite, heureLimite: creneau.heureLimite, actif: !creneau.actif },
      });
      setStopping(false);
      onChanged();
    } catch (failure) {
      setError((failure as ApiError).message);
    } finally {
      setBusy(false);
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
    <View style={styles.slotPanel}>
      <Text role="heading" style={styles.formTitle}>
        {days[creneau.jourSemaine - 1]} · {showTime(creneau.heureDebut)}
      </Text>
      {!creneau.actif && <Tag label="Arrêté" tone="neutral" />}
      <Text style={styles.small}>{deadlineLabel(creneau)}</Text>
      {lastOnline && (
        <Text style={styles.small}>C'est le dernier créneau : si vous l'arrêtez, l'activité passe hors ligne.</Text>
      )}
      <View style={styles.actions}>
        {creneau.actif && <LinkButton label="Modifier le délai" onPress={() => setEditing(true)} />}
        {creneau.actif ? (
          <LinkButton
            label="Arrêter le créneau"
            onPress={() => {
              setError(undefined);
              setStopping(true);
            }}
          />
        ) : (
          <LinkButton label={busy ? 'Un instant…' : 'Reprendre le créneau'} onPress={() => !busy && toggle()} />
        )}
      </View>
      {stopping && (
        <StopConfirm
          path={`/creneaux/${creneau.id}/arret`}
          tag="Arrêt du créneau"
          title={`Arrêter le créneau du ${days[creneau.jourSemaine - 1].toLowerCase()} à ${showTime(creneau.heureDebut)} ?`}
          confirmLabel="Arrêter le créneau"
          keepLabel="Garder le créneau"
          busy={busy}
          error={error}
          onConfirm={toggle}
          onCancel={() => setStopping(false)}
        />
      )}
      {!stopping && error !== undefined && (
        <Text role="alert" style={styles.error}>
          {error}
        </Text>
      )}
    </View>
  );
}

type StopPreview = {
  seancesRetirees: number;
  seancesGardees: { id: number; debut: string; inscrits: number }[];
  activiteHorsLigne: boolean;
};

// Stopping deletes the coming sessions without a booked client: the admin sees how many, and which booked
// sessions stay until they are cancelled, before confirming.
function StopConfirm({
  path,
  tag,
  title,
  confirmLabel,
  keepLabel,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  path: string;
  tag: string;
  title: string;
  confirmLabel: string;
  keepLabel: string;
  busy: boolean;
  error?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const router = useRouter();
  const [preview, setPreview] = useState<StopPreview>();
  const [loadError, setLoadError] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    api<StopPreview>(path, { signal: controller.signal }).then(setPreview, (failure: ApiError) => {
      if (!controller.signal.aborted) setLoadError(failure.message);
    });
    return () => controller.abort();
  }, [path]);

  const removed = preview?.seancesRetirees ?? 0;
  const kept = preview?.seancesGardees ?? [];
  return (
    <ConfirmDialog
      tone="danger"
      tag={tag}
      title={title}
      confirmLabel={confirmLabel}
      keepLabel={keepLabel}
      busy={busy}
      error={error ?? loadError}
      onConfirm={onConfirm}
      onClose={onCancel}
    >
      {preview === undefined ? (
        loadError === undefined && (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.small}>Calcul des séances concernées…</Text>
          </View>
        )
      ) : (
        <>
          {preview.activiteHorsLigne && <Paragraph>C'est le dernier créneau : l'activité passera hors ligne.</Paragraph>}
          <Paragraph>
            {removed === 0
              ? 'Aucune séance à venir ne sera retirée du planning.'
              : removed === 1
                ? '1 séance à venir sera retirée du planning.'
                : `${removed} séances à venir seront retirées du planning.`}
          </Paragraph>
          {kept.length > 0 && (
            <View style={styles.kept}>
              <Paragraph>
                {kept.length === 1
                  ? 'Cette séance a des inscrits : elle reste au planning. Annulez-la pour prévenir les clients.'
                  : `Ces ${kept.length} séances ont des inscrits : elles restent au planning. Annulez-les pour prévenir les clients.`}
              </Paragraph>
              {kept.map((seance) => (
                <LinkButton
                  key={seance.id}
                  label={`${formatLongDay(dayOf(seance.debut))} à ${formatTime(seance.debut)} · ${seance.inscrits} ${seance.inscrits === 1 ? 'inscrit' : 'inscrits'}`}
                  onPress={() => {
                    onCancel();
                    router.push(`/seance/${seance.id}`);
                  }}
                />
              ))}
            </View>
          )}
        </>
      )}
    </ConfirmDialog>
  );
}

function DeadlineForm({ creneau, onCancel, onSaved }: { creneau: Creneau; onCancel: () => void; onSaved: () => void }) {
  const [joursAvant, setJoursAvant] = useState(creneau.joursAvantLimite);
  const [heure, setHeure] = useState(creneau.heureLimite.slice(0, 5));
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);

  const save = async () => {
    if (sending) return;
    if (heure === '') {
      setError("Indiquez l'heure limite.");
      return;
    }
    const heureLimite = `${heure}:00`;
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
      <TimeField label="Heure limite" value={heure} onChange={setHeure} onSubmitEditing={save} error={error} />
      <DeadlinePreview jours={joursAvant} heure={heure} />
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
  const [limite, setLimite] = useState('20:00');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [sending, setSending] = useState(false);

  const save = async () => {
    if (sending) return;
    const found: Record<string, string> = {};
    if (jour === undefined) found.jour = 'Choisissez le jour.';
    if (debut === '') found.debut = "Indiquez l'heure de début.";
    if (limite === '') found.limite = "Indiquez l'heure limite.";
    setErrors(found);
    setFormError(undefined);
    if (Object.keys(found).length > 0) return;

    setSending(true);
    try {
      await api(`/activites/${activiteId}/creneaux`, {
        method: 'POST',
        body: { jourSemaine: jour, heureDebut: `${debut}:00`, joursAvantLimite: joursAvant, heureLimite: `${limite}:00` },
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
      <TimeField label="Heure de début" value={debut} onChange={setDebut} onSubmitEditing={save} error={errors.debut} />
      <Choices label="Annulation possible jusqu'à" choices={delayChoices} value={joursAvant} onChange={setJoursAvant} />
      <TimeField label="Heure limite" value={limite} onChange={setLimite} onSubmitEditing={save} error={errors.limite} />
      <DeadlinePreview jours={joursAvant} heure={limite} />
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

const styles = StyleSheet.create({
  layout: {
    gap: space.xl,
  },
  layoutBeside: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  list: {
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  listBeside: {
    width: 300,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    minHeight: sizes.touch,
    paddingVertical: space.m,
    paddingHorizontal: space.l,
  },
  itemDivider: {
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
  },
  itemCurrent: {
    backgroundColor: colors.primary,
  },
  itemHovered: {
    backgroundColor: colors.surfaceAlt,
  },
  itemText: {
    flex: 1,
    gap: 2,
  },
  itemName: {
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.text,
  },
  onPrimary: {
    color: colors.surface,
  },
  detail: {
    flex: 1,
    minWidth: 0,
  },
  facts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.l,
    marginTop: space.s,
  },
  fact: {
    flexGrow: 1,
    flexBasis: 180,
    alignItems: 'flex-start',
    gap: space.xs,
  },
  factValue: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.text,
  },
  creating: {
    maxWidth: 720,
    gap: space.l,
  },
  online: {
    width: '100%',
    maxWidth: 340,
  },
  card: {
    maxWidth: 1100,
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
  week: {
    gap: space.xl,
  },
  weekWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  weekGrid: {
    flex: 1,
    gap: space.l,
  },
  days: {
    flexDirection: 'row',
    gap: space.xs,
  },
  day: {
    flex: 1,
    gap: space.xs,
  },
  dayName: {
    paddingBottom: space.xs,
    textAlign: 'center',
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  slotButton: {
    minHeight: sizes.touch,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: space.xs,
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  slotButtonStopped: {
    backgroundColor: colors.surfaceAlt,
  },
  slotButtonHovered: {
    borderColor: colors.primary,
  },
  slotButtonChosen: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  slotTimeChosen: {
    color: colors.surface,
  },
  panel: {
    gap: space.l,
  },
  panelWide: {
    width: 360,
  },
  slotPanel: {
    gap: space.s,
    padding: space.l,
    backgroundColor: colors.surfaceAlt,
  },
  slotTime: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.text,
  },
  slotStopped: {
    color: colors.muted,
  },
  loading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
  },
  kept: {
    alignItems: 'flex-start',
    gap: space.s,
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
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
});
