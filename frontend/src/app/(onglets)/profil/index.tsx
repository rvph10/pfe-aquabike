import { useRouter } from 'expo-router';
import { ReactNode, useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { api, ApiError } from '../../../api/client';
import { useAuth } from '../../../auth/AuthProvider';
import { AppHeader } from '../../../components/AppHeader';
import { Button } from '../../../components/Button';
import { CartButtonSpacer } from '../../../components/CartButton';
import { LinkButton } from '../../../components/LinkButton';
import { Paragraph } from '../../../components/Paragraph';
import { SignInPrompt } from '../../../components/SignInPrompt';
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
};

// A visitor only reaches this tab in the app, where it invites them to sign in.
export default function ProfileScreen() {
  const { status } = useAuth();
  return status === 'signedIn' ? <Profile /> : <SignInPrompt text="Connectez-vous pour réserver vos séances, suivre vos réservations et le solde de vos cartes." />;
}

function Profile() {
  const router = useRouter();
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
    <ScrollView automaticallyAdjustKeyboardInsets contentInsetAdjustmentBehavior="automatic" style={styles.root}>
      <AppHeader />
      <View style={styles.page}>
        {Platform.OS === 'web' && <Title>Profil</Title>}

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
            <View style={wide && styles.side}>
              <Card title="Compte">
                {/* On the web this link is in the account menu of the header, which the app does not show. */}
                {Platform.OS !== 'web' && (
                  <LinkButton label="Déclarer une maladie" onPress={() => router.push('/declarer-maladie')} />
                )}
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
        value={value}
        onChangeText={setValue}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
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
    paddingVertical: Platform.OS === 'web' ? space.xxxl : space.l,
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
