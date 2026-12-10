import Ionicons from '@expo/vector-icons/Ionicons';
import { ReactNode, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInputInstance, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { Button } from '../components/Button';
import { LinkButton } from '../components/LinkButton';
import { Paragraph } from '../components/Paragraph';
import { PhoneField } from '../components/PhoneField';
import { TextField } from '../components/TextField';
import { Title } from '../components/Title';
import { colors, fonts, radius, space } from '../theme';
import { POSTAL_CODE } from '../utils/address';
import { adultBirthLimit, Day, today } from '../utils/dates';

const STEPS = 4;
const STEP_LABELS = ['Valider mon nom', 'Valider ma date', 'Valider mon adresse', 'Terminer'];

// A real day between 120 years ago and yesterday, from the three boxes; otherwise null.
function birthDay(day: string, month: string, year: string): Day | null {
  const d = Number(day);
  const m = Number(month);
  const y = Number(year);
  if (year.length !== 4 || !d || !m) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  const value = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const now = today();
  return value < now && y > Number(now.slice(0, 4)) - 120 ? value : null;
}

// The phone's first-time setup: one question a screen, each with its own keyboard and the phone's autofill,
// instead of the website's single form.
export default function CompleteProfile() {
  const { completeProfile, signOut } = useAuth();
  const { top, bottom } = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const [prenom, setPrenom] = useState('');
  const [nom, setNom] = useState('');
  const [jour, setJour] = useState('');
  const [mois, setMois] = useState('');
  const [annee, setAnnee] = useState('');
  const [rue, setRue] = useState('');
  const [codePostal, setCodePostal] = useState('');
  const [localite, setLocalite] = useState('');
  const [telephone, setTelephone] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const nomInput = useRef<TextInputInstance>(null);
  const moisInput = useRef<TextInputInstance>(null);
  const anneeInput = useRef<TextInputInstance>(null);
  const codePostalInput = useRef<TextInputInstance>(null);
  const localiteInput = useRef<TextInputInstance>(null);

  const dateNaissance = birthDay(jour, mois, annee);

  const finish = async (withPhone: boolean) => {
    if (dateNaissance === null || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await completeProfile({
        prenom: prenom.trim(),
        nom: nom.trim(),
        dateNaissance,
        adresse: `${rue.trim()}, ${codePostal.trim()} ${localite.trim()}`,
        telephone: withPhone && telephone.trim() !== '' ? telephone.trim() : null,
      });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.');
      setBusy(false);
    }
  };

  const next = () => {
    setError(undefined);
    if (step === 0 && (prenom.trim() === '' || nom.trim() === '')) return setError('Indiquez votre prénom et votre nom.');
    if (step === 1) {
      if (dateNaissance === null) return setError('Cette date ne semble pas correcte. Exemple : 14 03 1958.');
      if (dateNaissance > adultBirthLimit()) return setError('Il faut avoir au moins 18 ans pour vous inscrire.');
    }
    if (step === 2 && (rue.trim() === '' || codePostal === '' || localite.trim() === ''))
      return setError('Indiquez la rue, le code postal et la localité.');
    if (step === 2 && !POSTAL_CODE.test(codePostal)) return setError('Le code postal a 4 ou 5 chiffres, par exemple 1480.');
    if (step === STEPS - 1) return finish(true);
    setStep(step + 1);
  };

  let body: ReactNode;
  if (step === 0) {
    body = (
      <Question title="Comment vous appelez-vous ?" text="L'accueil vous reconnaît à votre nom quand vous arrivez au bassin.">
        <TextField
          label="Prénom"
          value={prenom}
          onChangeText={setPrenom}
          autoFocus
          autoComplete="given-name"
          textContentType="givenName"
          autoCapitalize="words"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => nomInput.current?.focus()}
        />
        <TextField
          ref={nomInput}
          label="Nom"
          value={nom}
          onChangeText={setNom}
          autoComplete="family-name"
          textContentType="familyName"
          autoCapitalize="words"
          returnKeyType="next"
          onSubmitEditing={next}
        />
      </Question>
    );
  } else if (step === 1) {
    body = (
      <Question
        title="Quelle est votre date de naissance ?"
        text="Elle figure sur votre dossier, comme pour toute prise en charge au centre."
      >
        <View style={styles.row}>
          <View style={styles.small}>
            <TextField
              label="Jour"
              value={jour}
              onChangeText={(value) => {
                setJour(value);
                if (value.length === 2) moisInput.current?.focus();
              }}
              placeholder="JJ"
              autoFocus
              keyboardType="number-pad"
              maxLength={2}
              autoComplete="birthdate-day"
              textContentType="birthdateDay"
            />
          </View>
          <View style={styles.small}>
            <TextField
              ref={moisInput}
              label="Mois"
              value={mois}
              onChangeText={(value) => {
                setMois(value);
                if (value.length === 2) anneeInput.current?.focus();
              }}
              placeholder="MM"
              keyboardType="number-pad"
              maxLength={2}
              autoComplete="birthdate-month"
              textContentType="birthdateMonth"
            />
          </View>
          <View style={styles.large}>
            <TextField
              ref={anneeInput}
              label="Année"
              value={annee}
              onChangeText={setAnnee}
              placeholder="AAAA"
              keyboardType="number-pad"
              maxLength={4}
              autoComplete="birthdate-year"
              textContentType="birthdateYear"
            />
          </View>
        </View>
      </Question>
    );
  } else if (step === 2) {
    body = (
      <Question title="Où habitez-vous ?" text="Votre adresse complète votre dossier. Elle ne sert à rien d'autre.">
        <TextField
          label="Rue et numéro"
          value={rue}
          onChangeText={setRue}
          autoFocus
          autoComplete="address-line1"
          textContentType="streetAddressLine1"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => codePostalInput.current?.focus()}
        />
        <View style={styles.row}>
          <View style={styles.large}>
            <TextField
              ref={codePostalInput}
              label="Code postal"
              value={codePostal}
              onChangeText={(value) => {
                const digits = value.replace(/\D/g, '');
                setCodePostal(digits);
                // A Belgian code has 4 digits and a French one 5: only a full French code moves on by itself.
                if (digits.length === 5) localiteInput.current?.focus();
              }}
              keyboardType="number-pad"
              maxLength={5}
              autoComplete="postal-code"
              textContentType="postalCode"
            />
          </View>
          <View style={styles.city}>
            <TextField
              ref={localiteInput}
              label="Localité"
              value={localite}
              onChangeText={setLocalite}
              textContentType="addressCity"
              autoCapitalize="words"
              returnKeyType="next"
              onSubmitEditing={next}
            />
          </View>
        </View>
      </Question>
    );
  } else {
    body = (
      <Question
        title="Un numéro pour vous joindre ?"
        text="Si une séance est annulée au dernier moment, l'accueil vous appelle. C'est facultatif."
      >
        <PhoneField label="Téléphone" value={telephone} onChange={setTelephone} autoFocus />
      </Question>
    );
  }

  return (
    <View style={[styles.root, { paddingTop: top }]}>
      <View style={styles.top}>
        {step > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Étape précédente"
            hitSlop={space.m}
            onPress={() => {
              setError(undefined);
              setStep(step - 1);
            }}
            style={styles.back}
          >
            <Ionicons name="chevron-back" size={28} color={colors.primary} />
          </Pressable>
        ) : (
          <View style={styles.back} />
        )}
        <View
          style={styles.progress}
          accessibilityRole="progressbar"
          accessibilityLabel={`Étape ${step + 1} sur ${STEPS}`}
          accessibilityValue={{ min: 1, max: STEPS, now: step + 1 }}
        >
          {Array.from({ length: STEPS }, (_, index) => (
            <View key={index} style={[styles.bar, index <= step && styles.barDone]} />
          ))}
        </View>
        <Text style={styles.count}>
          {step + 1}/{STEPS}
        </Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.page, { paddingBottom: bottom + space.xl }]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        {/* A new key per step: each question starts fresh, its first field focused. */}
        <View key={step} style={styles.step}>
          {body}
          {error !== undefined && (
            <Text role="alert" style={styles.error}>
              {error}
            </Text>
          )}
          <Button label={STEP_LABELS[step]} onPress={next} loading={busy} />
          {step === STEPS - 1 && <LinkButton label="Passer cette étape" onPress={() => finish(false)} />}
          {step === 0 && <LinkButton label="Ce n'est pas votre compte ? Se déconnecter" onPress={signOut} />}
        </View>
      </ScrollView>
    </View>
  );
}

function Question({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <>
      <View style={styles.heading}>
        <Title>{title}</Title>
        <Paragraph>{text}</Paragraph>
      </View>
      <View style={styles.fields}>{children}</View>
    </>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.l,
    paddingVertical: space.s,
  },
  back: {
    width: 44,
    height: 44,
    justifyContent: 'center',
  },
  progress: {
    flex: 1,
    flexDirection: 'row',
    gap: space.xs,
  },
  bar: {
    flex: 1,
    height: 6,
    borderRadius: radius.s,
    backgroundColor: colors.surfaceAlt,
  },
  barDone: {
    backgroundColor: colors.primary,
  },
  count: {
    width: 44,
    textAlign: 'right',
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.muted,
  },
  scroll: {
    flex: 1,
  },
  page: {
    paddingHorizontal: space.xl,
    paddingTop: space.xl,
  },
  step: {
    gap: space.xl,
  },
  heading: {
    gap: space.s,
  },
  fields: {
    gap: space.l,
  },
  row: {
    flexDirection: 'row',
    gap: space.m,
  },
  small: {
    flex: 1,
  },
  large: {
    flex: 1.4,
  },
  city: {
    flex: 2,
  },
  error: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.error,
  },
});
