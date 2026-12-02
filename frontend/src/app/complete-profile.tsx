import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { AuthLayout } from '../components/AuthLayout';
import { Button } from '../components/Button';
import { LinkButton } from '../components/LinkButton';
import { Paragraph } from '../components/Paragraph';
import { TextField } from '../components/TextField';
import { Title } from '../components/Title';
import { space } from '../theme';

// "12/03/1994" -> "1994-03-12", or null when the date does not exist.
function toIsoDate(value: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (match === null) return null;
  const [, day, month, year] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return date.getUTCDate() === Number(day) && date.getUTCMonth() === Number(month) - 1 ? `${year}-${month}-${day}` : null;
}

export default function CompleteProfile() {
  const { completeProfile, signOut } = useAuth();
  const [prenom, setPrenom] = useState('');
  const [nom, setNom] = useState('');
  const [dateNaissance, setDateNaissance] = useState('');
  const [adresse, setAdresse] = useState('');
  const [telephone, setTelephone] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit() {
    const isoDate = toIsoDate(dateNaissance);
    const next: Record<string, string> = {};
    if (prenom.trim() === '') next.prenom = 'Indiquez votre prénom.';
    if (nom.trim() === '') next.nom = 'Indiquez votre nom.';
    if (isoDate === null) next.dateNaissance = 'Format attendu : JJ/MM/AAAA.';
    if (adresse.trim() === '') next.adresse = 'Indiquez votre adresse.';
    setErrors(next);
    setFormError(undefined);
    if (Object.keys(next).length > 0 || isoDate === null) return;

    setBusy(true);
    try {
      await completeProfile({
        prenom: prenom.trim(),
        nom: nom.trim(),
        dateNaissance: isoDate,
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
        <TextField label="Prénom" value={prenom} onChangeText={setPrenom} autoComplete="given-name" textContentType="givenName" error={errors.prenom} />
        <TextField label="Nom" value={nom} onChangeText={setNom} autoComplete="family-name" textContentType="familyName" error={errors.nom} />
        <TextField
          label="Date de naissance"
          value={dateNaissance}
          onChangeText={setDateNaissance}
          placeholder="JJ/MM/AAAA"
          keyboardType="numbers-and-punctuation"
          autoComplete="birthdate-full"
          error={errors.dateNaissance}
        />
        <TextField label="Adresse" value={adresse} onChangeText={setAdresse} autoComplete="street-address" textContentType="fullStreetAddress" error={errors.adresse} />
        <TextField label="Téléphone (facultatif)" value={telephone} onChangeText={setTelephone} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" error={formError} />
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
});
