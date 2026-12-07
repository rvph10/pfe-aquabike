import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useRouter } from 'expo-router';
import { ReactNode, useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { api, ApiError } from '../../../api/client';
import { useAuth } from '../../../auth/AuthProvider';
import { Button } from '../../../components/Button';
import { isActive } from '../../../components/isActive';
import { LinkButton } from '../../../components/LinkButton';
import { Paragraph } from '../../../components/Paragraph';
import { PhoneField } from '../../../components/PhoneField';
import { registerPushToken } from '../../../notifications/registerPushToken';
import { colors, fonts, radius, sizes, space } from '../../../theme';
import { toLongDate } from '../../../utils/dates';

const DESK_PHONE = '02 355 33 24';

type Me = {
  email: string | null;
  nom: string | null;
  prenom: string | null;
  telephone: string | null;
  dateNaissance: string | null;
  adresse: string | null;
  recevoirRelances: boolean | null;
};

type Preferences = { email: boolean; push: boolean };

const CHANNELS: { label: string; preferences: Preferences }[] = [
  { label: 'Par email', preferences: { email: true, push: false } },
  { label: 'Sur ce téléphone', preferences: { email: false, push: true } },
  { label: 'Les deux', preferences: { email: true, push: true } },
];

// The phone version of the account: who is signed in, their details in one group, help in another, then sign out.
export default function Profile() {
  const router = useRouter();
  const { roles, signOut } = useAuth();
  const [me, setMe] = useState<Me>();
  const [loadError, setLoadError] = useState<string>();

  const load = useCallback(() => {
    setLoadError(undefined);
    api<Me>('/me').then(setMe, (e) => setLoadError(e instanceof ApiError ? e.message : 'Une erreur est survenue.'));
  }, []);

  useEffect(load, [load]);

  const askSignOut = () =>
    Alert.alert('Se déconnecter ?', 'Vous devrez recevoir un nouveau code pour vous reconnecter.', [
      { text: 'Rester connecté', style: 'cancel' },
      { text: 'Se déconnecter', style: 'destructive', onPress: signOut },
    ]);

  if (me === undefined) {
    return (
      <ScrollView style={styles.root} contentContainerStyle={styles.page} contentInsetAdjustmentBehavior="automatic">
        {loadError === undefined ? (
          <ActivityIndicator color={colors.primary} style={styles.loading} />
        ) : (
          <View style={styles.loadError}>
            <Paragraph>Impossible de charger votre profil. {loadError}</Paragraph>
            <Button label="Réessayer" onPress={load} />
          </View>
        )}
      </ScrollView>
    );
  }

  const name = [me.prenom, me.nom].filter(Boolean).join(' ');
  const initials = [me.prenom, me.nom]
    .map((part) => part?.charAt(0) ?? '')
    .join('')
    .toUpperCase();

  return (
    <ScrollView
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      style={styles.root}
      contentContainerStyle={styles.page}
      contentInsetAdjustmentBehavior="automatic"
    >
      <Stack.Screen options={{ headerStyle: { backgroundColor: colors.surfaceAlt } }} />
      <View style={styles.identity}>
        <View style={styles.avatar} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Text style={styles.initials}>{initials}</Text>
        </View>
        <View style={styles.identityText}>
          <Text role="heading" style={styles.name} numberOfLines={2}>
            {name === '' ? 'Mon compte' : name}
          </Text>
          {me.email !== null && (
            <Text style={styles.email} numberOfLines={1}>
              {me.email}
            </Text>
          )}
        </View>
      </View>

      <Section
        title="Mes informations"
        footer="Pour changer votre nom, votre date de naissance, votre adresse ou votre email, adressez-vous à l'accueil."
      >
        <InfoRow label="Date de naissance" value={me.dateNaissance === null ? null : toLongDate(me.dateNaissance)} />
        <InfoRow label="Adresse" value={me.adresse} />
        <PhoneRow telephone={me.telephone} onSaved={(telephone) => setMe({ ...me, telephone })} />
      </Section>

      {roles.includes('client') && <NotificationsSection />}

      {me.recevoirRelances !== null && (
        <RelancesSection value={me.recevoirRelances} onSaved={(recevoirRelances) => setMe({ ...me, recevoirRelances })} />
      )}

      <Section title="Aide">
        <LinkRow
          label="Déclarer une maladie"
          detail="Faites prolonger votre carte avec un certificat"
          onPress={() => router.push('/declarer-maladie')}
        />
        <LinkRow
          label="Appeler l'accueil"
          detail={DESK_PHONE}
          accessibilityRole="link"
          onPress={() => Linking.openURL('tel:+3223553324')}
        />
      </Section>

      <View style={styles.group}>
        <Pressable
          accessibilityRole="button"
          onPress={askSignOut}
          style={(state) => [styles.row, styles.signOut, isActive(state) && styles.rowActive]}
        >
          <Text style={styles.signOutLabel}>Se déconnecter</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

// A titled group of lines on a white block, as in the phone's own settings, with an optional note under it.
function Section({ title, footer, children }: { title: string; footer?: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text role="heading" style={styles.sectionTitle}>
        {title}
      </Text>
      <View style={styles.group}>{children}</View>
      {footer !== undefined && <Text style={styles.footer}>{footer}</Text>}
    </View>
  );
}

// The emails sent the day before a small class would be cancelled, to the clients who could fill it.
function RelancesSection({ value, onSaved }: { value: boolean; onSaved: (value: boolean) => void }) {
  const [saving, setSaving] = useState(false);

  const change = async (next: boolean) => {
    setSaving(true);
    try {
      await api('/me/relances', { method: 'PUT', body: { recevoir: next } });
      onSaved(next);
    } catch (e) {
      Alert.alert('Réglage non enregistré', e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section
      title="Emails"
      footer="S'il manque des inscrits à une séance que votre carte permet de réserver, nous vous écrivons la veille. Un email par jour au plus."
    >
      <View style={[styles.row, styles.line]}>
        <Text style={[styles.rowText, styles.value]}>Séances à compléter</Text>
        <Switch
          value={value}
          onValueChange={change}
          disabled={saving}
          accessibilityLabel="M'avertir quand une séance risque d'être annulée"
          trackColor={{ true: colors.primary, false: colors.border }}
          thumbColor={colors.surface}
        />
      </View>
    </Section>
  );
}

function InfoRow({ label, value, action }: { label: string; value: string | null; action?: ReactNode }) {
  return (
    <View style={[styles.row, styles.line]}>
      <View style={styles.rowText}>
        <Text style={styles.label}>{label}</Text>
        <Text style={[styles.value, value === null && styles.empty]}>{value ?? 'Non renseigné'}</Text>
      </View>
      {action}
    </View>
  );
}

function LinkRow({
  label,
  detail,
  accessibilityRole = 'button',
  onPress,
}: {
  label: string;
  detail: string;
  accessibilityRole?: 'button' | 'link';
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={accessibilityRole}
      onPress={onPress}
      style={(state) => [styles.row, styles.line, isActive(state) && styles.rowActive]}
    >
      <View style={styles.rowText}>
        <Text style={styles.value}>{label}</Text>
        <Text style={styles.label}>{detail}</Text>
      </View>
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );
}

// The only detail the client changes here: the front desk calls this number when a session is cancelled.
function PhoneRow({ telephone, onSaved }: { telephone: string | null; onSaved: (telephone: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  const startEditing = () => {
    setValue(telephone ?? '');
    setError(undefined);
    setEditing(true);
  };

  const save = async () => {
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
  };

  if (!editing) {
    return (
      <InfoRow
        label="Téléphone"
        value={telephone}
        action={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Modifier le téléphone"
            onPress={startEditing}
            hitSlop={space.s}
            style={styles.edit}
          >
            <Text style={styles.editLabel}>Modifier</Text>
          </Pressable>
        }
      />
    );
  }

  return (
    <View style={[styles.row, styles.line, styles.form]}>
      <PhoneField label="Téléphone (facultatif)" value={value} onChange={setValue} autoFocus error={error} />
      <Button label="Enregistrer" onPress={save} loading={saving} />
      <LinkButton label="Annuler" onPress={() => setEditing(false)} />
    </View>
  );
}

// How the client is told about a cancelled session or a freed place. Push is only offered here, on the phone.
function NotificationsSection() {
  const [preferences, setPreferences] = useState<Preferences>();
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<Preferences>('/me/notifications').then(setPreferences, (e) =>
      setError(e instanceof ApiError ? e.message : 'Une erreur est survenue.'),
    );
  }, []);

  const choose = async (next: Preferences) => {
    setSaving(true);
    setError(undefined);
    try {
      if (next.push && !(await registerPushToken(true))) {
        setError('Autorisez les notifications de Kineline dans les réglages du téléphone, puis réessayez.');
        return;
      }
      await api('/me/notifications', { method: 'PUT', body: next });
      setPreferences(next);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Les notifications ne sont pas disponibles sur ce téléphone.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.section}>
      <Text role="heading" style={styles.sectionTitle}>
        Être prévenu
      </Text>
      <View role="radiogroup" accessibilityLabel="Être prévenu" style={styles.group}>
        {preferences === undefined && error === undefined ? (
          <ActivityIndicator color={colors.primary} style={styles.row} />
        ) : (
          CHANNELS.map(({ label, preferences: channel }) => {
            const checked = preferences?.email === channel.email && preferences?.push === channel.push;
            return (
              <Pressable
                key={label}
                accessibilityRole="radio"
                aria-checked={checked}
                disabled={saving || preferences === undefined}
                onPress={() => choose(channel)}
                style={(state) => [styles.row, styles.line, isActive(state) && styles.rowActive]}
              >
                <Text style={[styles.value, styles.rowText]}>{label}</Text>
                {checked && <Ionicons name="checkmark" size={22} color={colors.primary} />}
              </Pressable>
            );
          })
        )}
      </View>
      {error !== undefined && (
        <Text role="alert" style={[styles.footer, styles.error]}>
          {error}
        </Text>
      )}
      <Text style={styles.footer}>Quand une séance est annulée ou qu'une place se libère pour vous.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surfaceAlt,
  },
  page: {
    gap: space.xxl,
    paddingHorizontal: space.l,
    paddingTop: space.l,
  },
  loading: {
    paddingVertical: space.xxl,
  },
  loadError: {
    gap: space.l,
  },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.l,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  initials: {
    fontFamily: fonts.extrabold,
    fontSize: 24,
    color: colors.accent,
  },
  identityText: {
    flex: 1,
    gap: 2,
  },
  name: {
    fontFamily: fonts.extrabold,
    fontSize: 22,
    lineHeight: 28,
    color: colors.primary,
  },
  email: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.muted,
  },
  section: {
    gap: space.s,
  },
  sectionTitle: {
    paddingHorizontal: space.xs,
    fontFamily: fonts.bold,
    fontSize: 13,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  group: {
    paddingLeft: space.l,
    borderRadius: radius.l,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  row: {
    minHeight: 60,
    justifyContent: 'center',
    paddingVertical: space.m,
    paddingRight: space.l,
  },
  // Lines are separated from the left text edge, the phone's own way.
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowActive: {
    backgroundColor: colors.surfaceAlt,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  label: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  value: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    color: colors.text,
  },
  empty: {
    fontFamily: fonts.regular,
    color: colors.muted,
  },
  chevron: {
    fontFamily: fonts.semibold,
    fontSize: 22,
    color: colors.muted,
  },
  edit: {
    minHeight: sizes.touch,
    justifyContent: 'center',
  },
  editLabel: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.primary,
  },
  form: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: space.m,
  },
  footer: {
    paddingHorizontal: space.xs,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 20,
    color: colors.muted,
  },
  error: {
    color: colors.error,
  },
  signOut: {
    alignItems: 'center',
  },
  signOutLabel: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    color: colors.error,
  },
});
