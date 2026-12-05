import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { Button } from '../../components/Button';
import { LinkButton } from '../../components/LinkButton';
import { Paragraph } from '../../components/Paragraph';
import { StaffLayout } from '../../components/StaffLayout';
import { Tag } from '../../components/Tag';
import { ActiviteChoix, Formule, FormuleForm } from '../../components/FormuleForm';
import { Title } from '../../components/Title';
import { colors, fonts, sizes, space } from '../../theme';
import { formatPrice } from '../../utils/prices';


type Tarifs = { activites: ActiviteChoix[]; formules: Formule[] };

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function describe(formule: Formule): string {
  const seances = formule.nbSeances === null ? 'Séances illimitées' : plural(formule.nbSeances, 'séance', 'séances');
  return `${seances} · valable ${plural(formule.validiteSemaines, 'semaine', 'semaines')} · ${formatPrice(formule.prix)}`;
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
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
});
