import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { LinkButton } from '../../components/LinkButton';
import { PageHeader } from '../../components/PageHeader';
import { Paragraph } from '../../components/Paragraph';
import { SettingsTabs } from '../../components/SettingsTabs';
import { StaffLayout } from '../../components/StaffLayout';
import { Column, Table, TableRow } from '../../components/Table';
import { Tag } from '../../components/Tag';
import { TextField } from '../../components/TextField';
import { colors, fonts, sizes, space } from '../../theme';

type Role = 'admin' | 'secretaire' | 'accueil';

type Employe = {
  id: string;
  prenom: string;
  nom: string;
  email: string;
  role: Role;
  actif: boolean;
  moi: boolean;
};

const roleLabels: Record<Role, string> = {
  admin: 'Administrateur',
  secretaire: 'Secrétaire',
  accueil: "Étudiant à l'accueil",
};

const roleChoices: { key: Role; label: string }[] = [
  { key: 'accueil', label: roleLabels.accueil },
  { key: 'secretaire', label: roleLabels.secretaire },
  { key: 'admin', label: roleLabels.admin },
];

const TABLE = 640;
const COLUMNS: Column[] = [{ label: 'Employé' }, { label: 'Rôle', width: 190 }, { label: 'Statut', width: 180 }, { label: '', width: 190 }];

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function summary(employes: Employe[]): string {
  const actifs = employes.filter((employe) => employe.actif);
  const count = (role: Role) => actifs.filter((employe) => employe.role === role).length;
  return [
    plural(count('admin'), 'administrateur', 'administrateurs'),
    plural(count('secretaire'), 'secrétaire', 'secrétaires'),
    `${plural(count('accueil'), 'étudiant', 'étudiants')} à l'accueil`,
  ].join(', ');
}

// B9 (UC25): the admin adds front desk students, secretaries and admins, and deactivates those who leave.
export default function Employes() {
  const [employes, setEmployes] = useState<Employe[]>();
  const [loadError, setLoadError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const reload = () => setAttempt((count) => count + 1);

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<Employe[]>('/employes', { signal: controller.signal }).then(
        (data) => {
          setEmployes(data);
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
    <StaffLayout active="reglages">
      <SettingsTabs active="employes" />
      <PageHeader title="Employés">
        {employes !== undefined && <Paragraph>{summary(employes)}</Paragraph>}
      </PageHeader>

      <View style={styles.columns}>
        <View style={styles.list}>
          {employes === undefined ? (
            loadError === undefined ? (
              <Paragraph>Chargement…</Paragraph>
            ) : (
              <Text role="alert" style={styles.error}>
                {loadError}
              </Text>
            )
          ) : (
            <Table label="Employés" columns={COLUMNS} minWidth={TABLE}>
              {employes.map((employe, index) => (
                <EmployeRow key={employe.id} index={index} employe={employe} onChanged={reload} />
              ))}
            </Table>
          )}
        </View>

        <View style={styles.side}>
          <EmployeForm title="Ajouter un employé" onSaved={reload} />
        </View>
      </View>
    </StaffLayout>
  );
}

function EmployeRow({ index, employe, onChanged }: { index: number; employe: Employe; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);

  const setActif = async (actif: boolean) => {
    if (sending) return;
    setSending(true);
    setError(undefined);
    try {
      await api(`/employes/${employe.id}/actif`, { method: 'PUT', body: { actif } });
      setConfirming(false);
      onChanged();
    } catch (failure) {
      setError((failure as ApiError).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <TableRow
        index={index}
        cells={[
          <View key="nom" style={styles.person}>
            <Text style={[styles.rowTitle, !employe.actif && styles.inactive]}>
              {employe.prenom} {employe.nom}
            </Text>
            <Text style={styles.small}>{employe.email}</Text>
          </View>,
          <Text key="role" style={styles.value}>
            {roleLabels[employe.role]}
          </Text>,
          <View key="statut" style={styles.tags}>
            {employe.actif ? <Tag label="Actif" /> : <Tag label="Désactivé" tone="neutral" />}
            {employe.moi && <Tag label="Vous" tone="soft" />}
          </View>,
          <View key="actions" style={styles.actions}>
            {!editing && <LinkButton label="Modifier" onPress={() => setEditing(true)} />}
            {!employe.moi &&
              (employe.actif ? (
                <LinkButton
                  label="Désactiver"
                  onPress={() => {
                    setEditing(false);
                    setError(undefined);
                    setConfirming(true);
                  }}
                />
              ) : (
                <LinkButton label={sending ? 'Un instant…' : 'Réactiver'} onPress={() => setActif(true)} />
              ))}
          </View>,
        ]}
        detail={
          editing ? (
            <EmployeForm
              title={`Modifier ${employe.prenom} ${employe.nom}`}
              employe={employe}
              onCancel={() => setEditing(false)}
              onSaved={() => {
                setEditing(false);
                onChanged();
              }}
            />
          ) : error !== undefined && !confirming ? (
            <Text role="alert" style={styles.error}>
              {error}
            </Text>
          ) : undefined
        }
      />
      {confirming && (
        <ConfirmDialog
          tone="danger"
          tag="Désactivation"
          title={`Désactiver ${employe.prenom} ${employe.nom} ?`}
          confirmLabel="Désactiver le compte"
          keepLabel="Garder le compte actif"
          busy={sending}
          error={error}
          onConfirm={() => setActif(false)}
          onClose={() => {
            setConfirming(false);
            setError(undefined);
          }}
        >
          <Paragraph>Cette personne ne pourra plus se connecter. Vous pourrez réactiver son compte plus tard.</Paragraph>
        </ConfirmDialog>
      )}
    </>
  );
}

function EmployeForm({
  title,
  employe,
  onCancel,
  onSaved,
}: {
  title: string;
  employe?: Employe;
  onCancel?: () => void;
  onSaved: () => void;
}) {
  const [prenom, setPrenom] = useState(employe?.prenom ?? '');
  const [nom, setNom] = useState(employe?.nom ?? '');
  const [email, setEmail] = useState(employe?.email ?? '');
  const [role, setRole] = useState<Role | undefined>(employe?.role);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [done, setDone] = useState<string>();
  const [sending, setSending] = useState(false);

  const save = async () => {
    if (sending) return;
    const found: Record<string, string> = {};
    if (prenom.trim() === '') found.prenom = 'Indiquez le prénom.';
    if (nom.trim() === '') found.nom = 'Indiquez le nom.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) found.email = 'Indiquez une adresse email valide.';
    if (role === undefined) found.role = 'Choisissez le rôle.';
    setErrors(found);
    setFormError(undefined);
    setDone(undefined);
    if (Object.keys(found).length > 0) return;

    setSending(true);
    const body = { prenom: prenom.trim(), nom: nom.trim(), email: email.trim(), role };
    try {
      if (employe === undefined) {
        const created = await api<Employe>('/employes', { method: 'POST', body });
        setDone(`${created.prenom} ${created.nom} peut maintenant se connecter avec l'adresse ${created.email}.`);
        setPrenom('');
        setNom('');
        setEmail('');
        setRole(undefined);
      } else {
        await api(`/employes/${employe.id}`, { method: 'PUT', body });
      }
      onSaved();
    } catch (failure) {
      setFormError((failure as ApiError).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <View style={styles.form}>
      <Text role="heading" style={styles.formTitle}>
        {title}
      </Text>
      <View style={styles.fields}>
        <View style={styles.cell}>
          <TextField onSubmitEditing={save} label="Prénom" value={prenom} onChangeText={setPrenom} maxLength={80} autoComplete="off" error={errors.prenom} />
        </View>
        <View style={styles.cell}>
          <TextField onSubmitEditing={save} label="Nom" value={nom} onChangeText={setNom} maxLength={80} autoComplete="off" error={errors.nom} />
        </View>
      </View>
      <View style={styles.field}>
        <TextField
          label="Adresse email"
          onSubmitEditing={save}
          value={email}
          onChangeText={setEmail}
          maxLength={256}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="off"
          error={errors.email}
        />
        <Text style={styles.small}>La personne se connecte avec un code envoyé à cette adresse.</Text>
      </View>
      {employe?.moi ? (
        <Text style={styles.small}>Vous ne pouvez pas changer votre propre rôle.</Text>
      ) : (
        <View style={styles.field}>
          <Text style={styles.label}>Rôle</Text>
          <View role="radiogroup" accessibilityLabel="Rôle" style={styles.choices}>
            {roleChoices.map((choice) => {
              const checked = choice.key === role;
              return (
                <Pressable
                  key={choice.key}
                  accessibilityRole="radio"
                  aria-checked={checked}
                  onPress={() => setRole(choice.key)}
                  style={[styles.choice, checked && styles.choiceChecked]}
                >
                  <Text style={[styles.choiceLabel, checked && styles.choiceLabelChecked]}>{choice.label}</Text>
                </Pressable>
              );
            })}
          </View>
          {errors.role !== undefined && (
            <Text role="alert" style={styles.error}>
              {errors.role}
            </Text>
          )}
          <Text style={styles.small}>
            Un étudiant voit Aujourd'hui, Clients et Vente. Une secrétaire voit aussi les fermetures et les suspensions,
            désactive un client et annule une séance. Un administrateur voit tout.
          </Text>
        </View>
      )}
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
      <View style={styles.fields}>
        <View style={styles.cell}>
          <Button label={employe === undefined ? "Ajouter l'employé" : "Enregistrer l'employé"} loading={sending} onPress={save} />
        </View>
        {onCancel !== undefined && (
          <View style={[styles.cell, styles.cancel]}>
            <LinkButton label="Annuler" onPress={onCancel} />
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  columns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    gap: space.xl,
  },
  list: {
    flexGrow: 999,
    flexShrink: 1,
    flexBasis: 480,
    minWidth: 0,
  },
  side: {
    flexGrow: 1,
    flexBasis: 300,
    maxWidth: 400,
    gap: space.m,
  },
  person: {
    gap: space.xs,
  },
  rowTitle: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.text,
  },
  inactive: {
    color: colors.muted,
  },
  value: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.text,
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.s,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: space.xl,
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
  fields: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.l,
  },
  cell: {
    flexGrow: 1,
    flexBasis: 140,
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
  done: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.primary,
  },
});
