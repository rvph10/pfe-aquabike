import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { ActivityTabs } from '../../components/ActivityTabs';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Dialog } from '../../components/Dialog';
import { LinkButton } from '../../components/LinkButton';
import { PageHeader } from '../../components/PageHeader';
import { Paragraph } from '../../components/Paragraph';
import { SectionTitle } from '../../components/SectionTitle';
import { SettingsTabs } from '../../components/SettingsTabs';
import { StaffLayout } from '../../components/StaffLayout';
import { Column, Table, TableRow } from '../../components/Table';
import { Tag } from '../../components/Tag';
import { ActiviteChoix, Formule, FormuleForm } from '../../components/FormuleForm';
import { colors, fonts, space } from '../../theme';
import { formatPrice } from '../../utils/prices';

type Tarifs = { activites: ActiviteChoix[]; formules: Formule[] };

const TABLE = 980;
const DIALOG_WIDTH = 640;
// From six formulas the list scrolls: five rows and a half stay in sight, the cut one shows there is more.
const MAX_ROWS = 5;
const ROWS_MAX_HEIGHT = 420;
const COLUMNS: Column[] = [
  { label: 'Formule' },
  { label: 'Séances', width: 110 },
  { label: 'Validité', width: 115 },
  { label: 'Prix', width: 80 },
  { label: 'Par séance', width: 100 },
  { label: 'Vendue', width: 90 },
  { label: 'Statut', width: 120 },
  { label: '', width: 200 },
];

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

// B7 (UC21): the admin manages the price list. A sold formula is archived, never changed.
export default function Formules() {
  const [tarifs, setTarifs] = useState<Tarifs>();
  const [loadError, setLoadError] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [done, setDone] = useState<string>();
  const [chosenId, setChosenId] = useState<number>();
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

  const shown = tarifs?.activites.find((activite) => activite.id === chosenId) ?? tarifs?.activites[0];

  return (
    <StaffLayout active="reglages">
      <SettingsTabs active="formules" />
      <PageHeader
        title="Formules"
        action={tarifs === undefined ? undefined : <Button label="Nouvelle formule" onPress={() => setCreating(true)} />}
      >
        <Paragraph>
          Une formule déjà vendue ne se modifie plus : archivez-la et créez-en une nouvelle. Les cartes déjà vendues la
          gardent.
        </Paragraph>
      </PageHeader>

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
          {creating && (
            <FormuleDialog
              title="Nouvelle formule"
              activites={tarifs.activites}
              onClose={() => setCreating(false)}
              onSaved={(activiteId) => {
                const online = tarifs.activites.find((activite) => activite.id === activiteId)?.actif === true;
                setCreating(false);
                setChosenId(activiteId);
                setDone(
                  online
                    ? "Formule enregistrée, en attente : elle n'est pas encore en vente. Vérifiez-la, puis cliquez sur « Mettre en vente »."
                    : "Formule enregistrée. Elle sera en vente quand l'activité sera mise en ligne.",
                );
                reload();
              }}
            />
          )}
          {done !== undefined && (
            <Text role="status" style={styles.done}>
              {done}
            </Text>
          )}
          {shown === undefined ? (
            <Paragraph>Aucune activité.</Paragraph>
          ) : (
            <>
              <ActivityTabs
                activities={tarifs.activites.map((activite) => activite.nom)}
                value={shown.nom}
                onChange={(nom) => setChosenId(tarifs.activites.find((activite) => activite.nom === nom)?.id)}
              />
              <FormuleGroup
                key={shown.id}
                activite={shown}
                formules={tarifs.formules.filter((formule) => formule.activiteId === shown.id)}
                activites={tarifs.activites}
                onChanged={reload}
              />
            </>
          )}
        </>
      )}
    </StaffLayout>
  );
}

// Adding or changing a formula opens above the table, which stays in place behind.
function FormuleDialog({
  title,
  activites,
  formule,
  onClose,
  onSaved,
}: {
  title: string;
  activites: ActiviteChoix[];
  formule?: Formule;
  onClose: () => void;
  onSaved: (activiteId: number) => void;
}) {
  return (
    <Dialog label={title} maxWidth={DIALOG_WIDTH} onClose={onClose}>
      <Text role="heading" style={styles.dialogTitle}>
        {title}
      </Text>
      <FormuleForm activites={activites} formule={formule} onCancel={onClose} onSaved={onSaved} />
    </Dialog>
  );
}

// Only a waiting formula can go: it was never sold, so no pass is touched.
function DeleteDialog({ formule, onClose, onDeleted }: { formule: Formule; onClose: () => void; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const remove = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await api(`/formules/${formule.id}`, { method: 'DELETE' });
      onDeleted();
    } catch (failure) {
      setError((failure as ApiError).message);
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      tone="danger"
      tag="Suppression"
      title={`Supprimer ${formule.nom} ?`}
      confirmLabel="Supprimer la formule"
      keepLabel="Garder la formule"
      busy={busy}
      error={error}
      onConfirm={remove}
      onClose={onClose}
    >
      <Paragraph>Cette formule n'a jamais été vendue : elle disparaît de la liste, aucune carte n'est touchée.</Paragraph>
    </ConfirmDialog>
  );
}

// Waiting formulas first, as they need the admin; then those on sale. The archived ones get their own table,
// folded: they only matter to put one back on sale. A waiting formula was never sold, so it can still change.
function FormuleGroup({
  activite,
  formules,
  activites,
  onChanged,
}: {
  activite: ActiviteChoix;
  formules: Formule[];
  activites: ActiviteChoix[];
  onChanged: () => void;
}) {
  const [showArchived, setShowArchived] = useState(false);
  const waiting = formules.filter((formule) => !formule.actif && formule.vendus === 0);
  const onSale = formules.filter((formule) => formule.actif);
  const archived = formules.filter((formule) => !formule.actif && formule.vendus > 0);
  const current = [...waiting, ...onSale];

  return (
    <View style={styles.group}>
      {current.length === 0 ? (
        <Paragraph>Aucune formule en vente.</Paragraph>
      ) : (
        <FormuleTable label={`Formules ${activite.nom}`} formules={current} activites={activites} onChanged={onChanged} />
      )}
      {archived.length > 0 && (
        <LinkButton
          label={
            showArchived
              ? 'Masquer les formules archivées'
              : archived.length === 1
                ? 'Voir la formule archivée'
                : `Voir les ${archived.length} formules archivées`
          }
          onPress={() => setShowArchived(!showArchived)}
        />
      )}
      {showArchived && archived.length > 0 && (
        <View style={styles.archivedGroup}>
          <SectionTitle>Formules archivées</SectionTitle>
          <FormuleTable
            label={`Formules archivées ${activite.nom}`}
            formules={archived}
            activites={activites}
            onChanged={onChanged}
          />
        </View>
      )}
    </View>
  );
}

function FormuleTable({
  label,
  formules,
  activites,
  onChanged,
}: {
  label: string;
  formules: Formule[];
  activites: ActiviteChoix[];
  onChanged: () => void;
}) {
  return (
    <Table
      label={label}
      columns={COLUMNS}
      minWidth={TABLE}
      maxBodyHeight={formules.length > MAX_ROWS ? ROWS_MAX_HEIGHT : undefined}
    >
      {formules.map((formule, index) => (
        <FormuleRow key={formule.id} index={index} formule={formule} activites={activites} onChanged={onChanged} />
      ))}
    </Table>
  );
}

function FormuleRow({
  index,
  formule,
  activites,
  onChanged,
}: {
  index: number;
  formule: Formule;
  activites: ActiviteChoix[];
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string>();
  const waiting = !formule.actif && formule.vendus === 0;

  const toggle = async () => {
    setError(undefined);
    try {
      await api(`/formules/${formule.id}/actif`, { method: 'PUT', body: { actif: !formule.actif } });
      onChanged();
    } catch (failure) {
      setError((failure as ApiError).message);
    }
  };

  return (
    <TableRow
      index={index}
      cells={[
        <View key="nom" style={styles.name}>
          <Text style={[styles.rowTitle, !formule.actif && styles.archived]}>{formule.nom}</Text>
          {formule.estEssai && <Tag label="Essai" tone="soft" />}
        </View>,
        <Text key="seances" style={styles.value}>
          {formule.nbSeances === null ? 'Illimitées' : plural(formule.nbSeances, 'séance', 'séances')}
        </Text>,
        <Text key="validite" style={styles.value}>
          {plural(formule.validiteSemaines, 'semaine', 'semaines')}
        </Text>,
        <Text key="prix" style={styles.value}>
          {formatPrice(formule.prix)}
        </Text>,
        <Text key="parSeance" style={styles.value}>
          {formule.nbSeances === null ? '–' : formatPrice(formule.prix / formule.nbSeances)}
        </Text>,
        <Text key="vendue" style={styles.value}>
          {formule.vendus === 0 ? 'Jamais' : `${formule.vendus} fois`}
        </Text>,
        <View key="statut" style={styles.name}>
          {formule.actif ? <Tag label="En vente" /> : formule.vendus === 0 ? <Tag label="Brouillon" tone="soft" /> : <Tag label="Archivée" tone="neutral" />}
        </View>,
        <View key="actions" style={styles.actionCell}>
          <View style={styles.actions}>
            {formule.vendus === 0 && <LinkButton label="Modifier" onPress={() => setEditing(true)} />}
            <LinkButton
              label={formule.actif ? 'Archiver' : formule.vendus === 0 ? 'Mettre en vente' : 'Remettre en vente'}
              onPress={toggle}
            />
            {waiting && <LinkButton label="Supprimer" onPress={() => setDeleting(true)} />}
          </View>
          {editing && (
            <FormuleDialog
              title={`Modifier ${formule.nom}`}
              activites={activites}
              formule={formule}
              onClose={() => setEditing(false)}
              onSaved={() => {
                setEditing(false);
                onChanged();
              }}
            />
          )}
          {deleting && (
            <DeleteDialog
              formule={formule}
              onClose={() => setDeleting(false)}
              onDeleted={() => {
                setDeleting(false);
                onChanged();
              }}
            />
          )}
        </View>,
      ]}
      detail={
        error === undefined ? undefined : (
          <Text role="alert" style={styles.error}>
            {error}
          </Text>
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  dialogTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 30,
    lineHeight: 32,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  done: {
    maxWidth: 720,
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.primary,
  },
  group: {
    maxWidth: 1100,
    gap: space.m,
  },
  name: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.s,
  },
  rowTitle: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.text,
  },
  archived: {
    color: colors.muted,
  },
  archivedGroup: {
    gap: space.s,
    marginTop: space.l,
  },
  value: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.text,
  },
  actionCell: {
    gap: space.xs,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: space.xl,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
});
