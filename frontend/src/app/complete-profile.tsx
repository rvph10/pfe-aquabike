import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { AuthLayout } from '../components/AuthLayout';
import { Button } from '../components/Button';
import { DateField } from '../components/DateField';
import { LinkButton } from '../components/LinkButton';
import { Paragraph } from '../components/Paragraph';
import { TextField } from '../components/TextField';
import { Title } from '../components/Title';
import { colors, fonts, space, textSize } from '../theme';
import { adultBirthLimit, Day, today } from '../utils/dates';

export default function CompleteProfile() {
  const { completeProfile, signOut } = useAuth();
  const [prenom, setPrenom] = useState('');
  const [nom, setNom] = useState('');
  const [dateNaissance, setDateNaissance] = useState<Day | null>(null);
  const [adresse, setAdresse] = useState('');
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
    if (adresse.trim() === '') next.adresse = 'Indiquez votre adresse.';
    setErrors(next);
    setFormError(undefined);
    if (Object.keys(next).length > 0 || dateNaissance === null) return;

    setBusy(true);
    try {
      await completeProfile({
        prenom: prenom.trim(),
        nom: nom.trim(),
        dateNaissance,
        adresse: adresse.trim(),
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
        <TextField onSubmitEditing={submit} label="Prénom" value={prenom} onChangeText={setPrenom} autoComplete="given-name" textContentType="givenName" error={errors.prenom} />
        <TextField onSubmitEditing={submit} label="Nom" value={nom} onChangeText={setNom} autoComplete="family-name" textContentType="familyName" error={errors.nom} />
        <DateField
          label="Date de naissance"
          value={dateNaissance}
          onChange={setDateNaissance}
          minimumDate={`${Number(now.slice(0, 4)) - 120}${now.slice(4)}`}
          maximumDate={adultBirthLimit()}
          initialDate="1960-01-01"
          error={errors.dateNaissance}
        />
        <TextField onSubmitEditing={submit} label="Adresse" value={adresse} onChangeText={setAdresse} autoComplete="street-address" textContentType="fullStreetAddress" error={errors.adresse} />
        <TextField onSubmitEditing={submit} label="Téléphone (facultatif)" value={telephone} onChangeText={setTelephone} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" />
        {formError !== undefined && (
          <Text role="alert" style={styles.error}>
            {formError}
          </Text>
        )}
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
  error: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.error,
  },
});
