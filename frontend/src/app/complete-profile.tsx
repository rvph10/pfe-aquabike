import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { AuthLayout } from '../components/AuthLayout';
import { Button } from '../components/Button';
import { DateField } from '../components/DateField';
import { LinkButton } from '../components/LinkButton';
import { Paragraph } from '../components/Paragraph';
import { PhoneField } from '../components/PhoneField';
import { ErrorSummary, focusFirstError } from '../components/ErrorSummary';
import { TextField } from '../components/TextField';
import { Title } from '../components/Title';
import { colors, fonts, space, textSize } from '../theme';
import { POSTAL_CODE } from '../utils/address';
import { adultBirthLimit, Day, today } from '../utils/dates';

export default function CompleteProfile() {
  const { completeProfile, signOut } = useAuth();
  const [prenom, setPrenom] = useState('');
  const [nom, setNom] = useState('');
  const [dateNaissance, setDateNaissance] = useState<Day | null>(null);
  const [rue, setRue] = useState('');
  const [codePostal, setCodePostal] = useState('');
  const [localite, setLocalite] = useState('');
  const [telephone, setTelephone] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const now = today();

  async function submit() {
    if (busy) return;
    const next: Record<string, string> = {};
    if (prenom.trim() === '') next.prenom = 'Indiquez votre prénom.';
    if (nom.trim() === '') next.nom = 'Indiquez votre nom.';
    if (dateNaissance === null) next.dateNaissance = 'Indiquez votre date de naissance.';
    if (rue.trim() === '') next.rue = 'Indiquez la rue et le numéro.';
    if (!POSTAL_CODE.test(codePostal)) next.codePostal = 'Indiquez 4 ou 5 chiffres, par exemple 1480.';
    if (localite.trim() === '') next.localite = 'Indiquez la localité.';
    setErrors(next);
    setFormError(undefined);
    if (Object.keys(next).length > 0 || dateNaissance === null) {
      focusFirstError();
      return;
    }

    setBusy(true);
    try {
      await completeProfile({
        prenom: prenom.trim(),
        nom: nom.trim(),
        dateNaissance,
        adresse: `${rue.trim()}, ${codePostal} ${localite.trim()}`,
        telephone: telephone.trim() === '' ? null : telephone.trim(),
      });
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout>
      <View style={styles.heading}>
        <Title>Votre profil</Title>
        <Paragraph>Encore une étape. Ces informations servent à l'accueil pour vos réservations.</Paragraph>
      </View>
      <View style={styles.fields}>
        <TextField onSubmitEditing={submit} label="Prénom" value={prenom} onChangeText={setPrenom} autoComplete="given-name" textContentType="givenName" summarized error={errors.prenom} />
        <TextField onSubmitEditing={submit} label="Nom" value={nom} onChangeText={setNom} autoComplete="family-name" textContentType="familyName" summarized error={errors.nom} />
        <DateField
          label="Date de naissance"
          value={dateNaissance}
          onChange={setDateNaissance}
          minimumDate={`${Number(now.slice(0, 4)) - 120}${now.slice(4)}`}
          maximumDate={adultBirthLimit()}
          initialDate="1960-01-01"
          summarized error={errors.dateNaissance}
        />
        <TextField
          onSubmitEditing={submit}
          label="Rue et numéro"
          value={rue}
          onChangeText={setRue}
          autoComplete="address-line1"
          textContentType="streetAddressLine1"
          summarized error={errors.rue}
        />
        <View style={styles.row}>
          <View style={styles.postalCode}>
            <TextField
              label="Code postal"
              value={codePostal}
              onChangeText={(value) => setCodePostal(value.replace(/\D/g, ''))}
              keyboardType="number-pad"
              inputMode="numeric"
              maxLength={5}
              autoComplete="postal-code"
              textContentType="postalCode"
              onSubmitEditing={submit}
              summarized error={errors.codePostal}
            />
          </View>
          <View style={styles.cell}>
            <TextField
              onSubmitEditing={submit}
              label="Localité"
              value={localite}
              onChangeText={setLocalite}
              textContentType="addressCity"
              summarized error={errors.localite}
            />
          </View>
        </View>
        <PhoneField label="Téléphone (facultatif)" value={telephone} onChange={setTelephone} onSubmitEditing={submit} />
        {formError !== undefined && (
          <Text role="alert" style={styles.error}>
            {formError}
          </Text>
        )}
        <ErrorSummary count={Object.keys(errors).length} />
        <Button label="Enregistrer" onPress={submit} loading={busy} />
      </View>
      <LinkButton label="Se déconnecter" onPress={signOut} />
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  heading: {
    gap: space.m,
  },
  fields: {
    gap: space.l,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.l,
  },
  postalCode: {
    flexGrow: 0,
    flexBasis: 160,
  },
  cell: {
    flexGrow: 1,
    flexBasis: 200,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.error,
  },
});
