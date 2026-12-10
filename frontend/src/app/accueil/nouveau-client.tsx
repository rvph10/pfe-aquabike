import { useRouter } from 'expo-router';
import { useId, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { Button } from '../../components/Button';
import type { ClientSummary } from '../../components/ClientSearch';
import { DateField } from '../../components/DateField';
import { LinkButton } from '../../components/LinkButton';
import { PageHeader } from '../../components/PageHeader';
import { Paragraph } from '../../components/Paragraph';
import { PhoneField } from '../../components/PhoneField';
import { StaffLayout } from '../../components/StaffLayout';
import { ErrorSummary, focusFirstError } from '../../components/ErrorSummary';
import { invalid, TextField } from '../../components/TextField';
import { isActive } from '../../components/isActive';
import { colors, fonts, sizes, space } from '../../theme';
import { POSTAL_CODE } from '../../utils/address';
import { adultBirthLimit, Day, today } from '../../utils/dates';

type Next = 'file' | 'sale';

// B3: the front desk registers a client. Without an email the record has no account.
export default function NewClient() {
  const router = useRouter();
  const [prenom, setPrenom] = useState('');
  const [nom, setNom] = useState('');
  const [dateNaissance, setDateNaissance] = useState<Day | null>(null);
  const [telephone, setTelephone] = useState('');
  const [rue, setRue] = useState('');
  const [codePostal, setCodePostal] = useState('');
  const [commune, setCommune] = useState('');
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const consentError = useId();
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState<Next | null>(null);

  const now = today();

  async function submit(next: Next) {
    if (busy !== null) return;
    const found: Record<string, string> = {};
    if (prenom.trim() === '') found.prenom = 'Indiquez le prénom.';
    if (nom.trim() === '') found.nom = 'Indiquez le nom.';
    if (dateNaissance === null) found.dateNaissance = 'Indiquez la date de naissance.';
    if (rue.trim() === '') found.rue = "Indiquez l'adresse.";
    if (!POSTAL_CODE.test(codePostal)) found.codePostal = 'Indiquez 4 ou 5 chiffres, par exemple 1480.';
    if (commune.trim() === '') found.commune = 'Indiquez la commune.';
    if (email.trim() !== '' && !email.includes('@')) found.email = 'Adresse email invalide.';
    if (!consent) found.consent = "Le client doit accepter pour créer la fiche.";
    setErrors(found);
    setFormError(undefined);
    if (Object.keys(found).length > 0 || dateNaissance === null) {
      focusFirstError();
      return;
    }

    setBusy(next);
    try {
      const client = await api<ClientSummary>('/clients', {
        method: 'POST',
        body: {
          prenom: prenom.trim(),
          nom: nom.trim(),
          dateNaissance,
          telephone: telephone.trim() === '' ? null : telephone.trim(),
          adresse: `${rue.trim()}, ${codePostal.trim()} ${commune.trim()}`,
          email: email.trim() === '' ? null : email.trim(),
          consentement: consent,
        },
      });
      if (next === 'sale') router.replace({ pathname: '/accueil/vente', params: { client: client.id } });
      else router.replace({ pathname: '/accueil/clients', params: { id: client.id } });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'email_taken') {
        setErrors({ email: e.message });
        focusFirstError();
      } else setFormError(e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <StaffLayout active="clients">
      <LinkButton label="Retour aux clients" onPress={() => router.navigate('/accueil/clients')} />
      <PageHeader title="Nouveau client">
        <Paragraph>Vérifiez d'abord que le client n'a pas déjà une fiche avec la recherche.</Paragraph>
      </PageHeader>

      <View style={styles.form}>
        <View style={styles.row}>
          <View style={styles.cell}>
            <TextField onSubmitEditing={() => submit('file')} label="Prénom" value={prenom} onChangeText={setPrenom} summarized error={errors.prenom} />
          </View>
          <View style={styles.cell}>
            <TextField onSubmitEditing={() => submit('file')} label="Nom" value={nom} onChangeText={setNom} summarized error={errors.nom} />
          </View>
        </View>
        <View style={styles.row}>
          <View style={styles.cell}>
            <DateField
              label="Date de naissance"
              value={dateNaissance}
              onChange={setDateNaissance}
              minimumDate={`${Number(now.slice(0, 4)) - 120}${now.slice(4)}`}
              maximumDate={adultBirthLimit()}
              initialDate="1955-01-01"
              summarized error={errors.dateNaissance}
            />
          </View>
          <View style={styles.cell}>
            <PhoneField label="Téléphone (facultatif)" value={telephone} onChange={setTelephone} onSubmitEditing={() => submit('file')} />
            <Text style={styles.hint}>Pour prévenir le client si un cours est annulé.</Text>
          </View>
        </View>
        <TextField onSubmitEditing={() => submit('file')} label="Adresse" value={rue} onChangeText={setRue} placeholder="Rue et numéro" summarized error={errors.rue} />
        <View style={styles.row}>
          <View style={styles.postalCode}>
            <TextField
              label="Code postal"
              value={codePostal}
              onChangeText={(value) => setCodePostal(value.replace(/\D/g, ''))}
              keyboardType="number-pad"
              inputMode="numeric"
              maxLength={5}
              onSubmitEditing={() => submit('file')}
              summarized error={errors.codePostal}
            />
          </View>
          <View style={styles.cell}>
            <TextField onSubmitEditing={() => submit('file')} label="Commune" value={commune} onChangeText={setCommune} summarized error={errors.commune} />
          </View>
        </View>

        <View style={styles.account}>
          <TextField
            label="Adresse email (facultatif)"
            onSubmitEditing={() => submit('file')}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            summarized error={errors.email}
          />
          <Text style={styles.hint}>
            Avec un email, le client peut se connecter avec un code reçu par email et réserver lui-même. Sans email, la fiche est créée sans
            compte et l'accueil réserve pour lui.
          </Text>
        </View>

        <View style={styles.field}>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel="Le client accepte que Kineline conserve ces informations"
            aria-checked={consent}
            onPress={() => setConsent(!consent)}
            style={styles.consent}
            {...invalid(errors.consent, consentError)}
          >
            {(state) => (
              <>
                <View style={[styles.box, consent ? styles.boxChecked : isActive(state) && styles.boxHovered]}>
                  {consent && <View style={styles.boxMark} />}
                </View>
                <Text style={styles.consentText}>Le client accepte que Kineline conserve ces informations pour gérer ses réservations.</Text>
              </>
            )}
          </Pressable>
          {errors.consent !== undefined && (
            <Text id={consentError} style={styles.error}>
              {errors.consent}
            </Text>
          )}
        </View>

        <ErrorSummary count={Object.keys(errors).length} />
        {formError !== undefined && (
          <Text role="alert" style={styles.error}>
            {formError}
          </Text>
        )}

        <View style={styles.row}>
          <View style={styles.cell}>
            <Button label="Créer la fiche" onPress={() => submit('file')} loading={busy === 'file'} disabled={busy === 'sale'} />
          </View>
          <View style={styles.cell}>
            <Button
              label="Créer et vendre une formule"
              variant="secondary"
              onPress={() => submit('sale')}
              loading={busy === 'sale'}
              disabled={busy === 'file'}
            />
          </View>
        </View>
      </View>
    </StaffLayout>
  );
}

const styles = StyleSheet.create({
  form: {
    maxWidth: 720,
    gap: space.xl,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xl,
  },
  cell: {
    flexGrow: 1,
    flexBasis: 240,
    gap: space.s,
  },
  postalCode: {
    flexGrow: 0,
    flexBasis: 180,
  },
  hint: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 20,
    color: colors.muted,
  },
  account: {
    gap: space.s,
    paddingTop: space.xl,
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
  },
  field: {
    gap: space.s,
  },
  consent: {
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
  boxHovered: {
    backgroundColor: colors.surfaceAlt,
  },
  boxMark: {
    width: 10,
    height: 10,
    backgroundColor: colors.accent,
  },
  consentText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 22,
    color: colors.text,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
});
