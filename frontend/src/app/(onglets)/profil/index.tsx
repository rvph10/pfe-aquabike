import { ReactNode, useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { api, ApiError } from '../../../api/client';
import { useAuth } from '../../../auth/AuthProvider';
import { AppHeader } from '../../../components/AppHeader';
import { Button } from '../../../components/Button';
import { CartButtonSpacer } from '../../../components/CartButton';
import { LinkButton } from '../../../components/LinkButton';
import { Paragraph } from '../../../components/Paragraph';
import { TextField } from '../../../components/TextField';
import { Title } from '../../../components/Title';
import { colors, fonts, sizes, space } from '../../../theme';
import { toLongDate } from '../../../utils/dates';

const WIDE = 900;
const MAX_WIDTH = 1200;

type Me = {
  email: string | null;
  nom: string | null;
  prenom: string | null;
  telephone: string | null;
  dateNaissance: string | null;
  adresse: string | null;
  recevoirRelances: boolean | null;
};

export default function Profile() {
  const { signOut } = useAuth();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const [me, setMe] = useState<Me>();
  const [loadError, setLoadError] = useState<string>();

  const load = useCallback(() => {
    setLoadError(undefined);
    api<Me>('/me').then(setMe, (e) => setLoadError(e instanceof ApiError ? e.message : 'Une erreur est survenue.'));
  }, []);

  useEffect(load, [load]);

  return (
    <ScrollView automaticallyAdjustKeyboardInsets style={styles.root}>
      <AppHeader />
      <View style={styles.page}>
        <Title>Profil</Title>

        {me === undefined ? (
          loadError === undefined ? (
            <ActivityIndicator color={colors.primary} style={styles.loading} />
          ) : (
            <View style={styles.loadError}>
              <Paragraph>Impossible de charger votre profil. {loadError}</Paragraph>
              <View style={styles.action}>
                <Button label="Réessayer" onPress={load} />
              </View>
            </View>
          )
        ) : (
          <View style={[styles.columns, wide && styles.columnsWide]}>
            <View style={wide && styles.main}>
              <ContactCard me={me} onPhoneSaved={(telephone) => setMe({ ...me, telephone })} />
            </View>
            <View style={[styles.columns, wide && styles.side]}>
              {me.recevoirRelances !== null && (
                <RelancesCard value={me.recevoirRelances} onSaved={(recevoirRelances) => setMe({ ...me, recevoirRelances })} />
              )}
              <Card title="Compte">
                <Button label="Se déconnecter" variant="secondary" onPress={signOut} />
              </Card>
            </View>
          </View>
        )}
      </View>
      <CartButtonSpacer />
    </ScrollView>
  );
}

// Identity details only change at the front desk, so a pass cannot be handed to someone else.
function ContactCard({ me, onPhoneSaved }: { me: Me; onPhoneSaved: (telephone: string | null) => void }) {
  return (
    <Card title="Coordonnées">
      <View>
        <Row label="Nom" value={me.prenom && me.nom ? `${me.prenom} ${me.nom}` : null} />
        <Row label="Date de naissance" value={me.dateNaissance === null ? null : toLongDate(me.dateNaissance)} />
        <Row label="Adresse" value={me.adresse} />
        <Row label="Email" value={me.email} />
        <PhoneRow telephone={me.telephone} onSaved={onPhoneSaved} />
      </View>
      <Paragraph style={styles.note}>Pour modifier votre nom, votre date de naissance, votre adresse ou votre email, adressez-vous à l'accueil.</Paragraph>
    </Card>
  );
}

function PhoneRow({ telephone, onSaved }: { telephone: string | null; onSaved: (telephone: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  function startEditing() {
    setValue(telephone ?? '');
    setError(undefined);
    setEditing(true);
  }

  async function save() {
    if (saving) return;
    const next = value.trim() === '' ? null : value.trim();
    setSaving(true);
    setError(undefined);
    try {
      await api('/me/phone', { method: 'PUT', body: { telephone: next } });
      onSaved(next);
      setEditing(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.');
    } finally {
      setSaving(false);
    }
  }

  if (!editing) {
    return <Row label="Téléphone" value={telephone} action={<LinkButton label="Modifier" onPress={startEditing} />} />;
  }

  return (
    <View style={[styles.row, styles.form]}>
      <TextField
        label="Téléphone (facultatif)"
        onSubmitEditing={save}
        value={value}
        onChangeText={setValue}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
        autoFocus
        error={error}
      />
      <View style={styles.buttons}>
        <View style={styles.action}>
          <Button label="Enregistrer" onPress={save} loading={saving} />
        </View>
        <LinkButton label="Annuler" onPress={() => setEditing(false)} />
      </View>
    </View>
  );
}

// The emails sent the day before a small class would be cancelled, to the clients who could fill it.
function RelancesCard({ value, onSaved }: { value: boolean; onSaved: (value: boolean) => void }) {
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  async function toggle() {
    setSaving(true);
    setError(undefined);
    try {
      await api('/me/relances', { method: 'PUT', body: { recevoir: !value } });
      onSaved(!value);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card title="Emails">
      <Pressable accessibilityRole="checkbox" aria-checked={value} disabled={saving} onPress={toggle} style={styles.check}>
        <View style={[styles.box, value && styles.boxChecked]}>{value && <View style={styles.boxMark} />}</View>
        <View style={styles.rowText}>
          <Text style={styles.checkLabel}>M'avertir quand une séance risque d'être annulée</Text>
          <Text style={styles.rowLabel}>
            S'il manque des inscrits à une séance que votre carte permet de réserver, nous vous écrivons la veille. Un email par jour au
            plus.
          </Text>
        </View>
      </Pressable>
      {error !== undefined && (
        <Text role="alert" style={styles.error}>
          {error}
        </Text>
      )}
    </Card>
  );
}

function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text role="heading" style={styles.cardTitle}>
          {title}
        </Text>
        {action}
      </View>
      {children}
    </View>
  );
}

function Row({ label, value, action }: { label: string; value: string | null; action?: ReactNode }) {
  return (
    <View style={[styles.row, styles.rowLine]}>
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={[styles.rowValue, value === null && styles.rowEmpty]}>{value ?? 'Non renseigné'}</Text>
      </View>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  page: {
    width: '100%',
    maxWidth: MAX_WIDTH,
    alignSelf: 'center',
    gap: space.xxl,
    paddingHorizontal: space.xl,
    paddingVertical: space.xxxl,
  },
  loading: {
    alignSelf: 'flex-start',
    paddingVertical: space.xxl,
  },
  loadError: {
    gap: space.l,
  },
  columns: {
    gap: space.xxl,
  },
  columnsWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  main: {
    flex: 3,
  },
  side: {
    flex: 2,
  },
  card: {
    gap: space.l,
    padding: space.xxl,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  cardHeader: {
    minHeight: sizes.touch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: space.m,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  cardTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 20,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  row: {
    gap: space.xs,
    paddingVertical: space.m,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rowLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.l,
  },
  rowText: {
    flex: 1,
    gap: space.xs,
  },
  rowLabel: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  rowValue: {
    fontFamily: fonts.regular,
    fontSize: 17,
    color: colors.text,
  },
  rowEmpty: {
    color: colors.muted,
  },
  form: {
    gap: space.l,
  },
  check: {
    minHeight: sizes.touch,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.m,
  },
  box: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: sizes.border,
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  boxChecked: {
    backgroundColor: colors.primary,
  },
  boxMark: {
    width: 10,
    height: 10,
    backgroundColor: colors.accent,
  },
  checkLabel: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.text,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
  note: {
    fontSize: 14,
  },
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.xl,
  },
  action: {
    width: 200,
  },
});
