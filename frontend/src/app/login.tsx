import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, Text, TextInputInstance, View } from 'react-native';

import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { AuthLayout } from '../components/AuthLayout';
import { Button } from '../components/Button';
import { LinkButton } from '../components/LinkButton';
import { Paragraph } from '../components/Paragraph';
import { Tag } from '../components/Tag';
import { TextField } from '../components/TextField';
import { Title } from '../components/Title';
import { colors, fonts, space } from '../theme';
import { returnPath } from '../utils/returnPath';

const RESEND_DELAY = 60;
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default function Login() {
  const router = useRouter();
  const { sendCode, verifyCode } = useAuth();
  const { retour } = useLocalSearchParams<{ retour?: string }>();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const codeInput = useRef<TextInputInstance>(null);

  // On the web, autoFocus has no effect on this field when it replaces the email field.
  useEffect(() => {
    if (step === 'code') codeInput.current?.focus();
  }, [step]);

  useEffect(() => {
    if (resendIn === 0) return;
    const timer = setTimeout(() => setResendIn(resendIn - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  const requestCode = () =>
    run(async () => {
      if (!EMAIL_PATTERN.test(email.trim())) throw new ApiError(400, 'validation_failed', 'Cette adresse ne semble pas complète.');
      await sendCode(email.trim());
      setCode('');
      setStep('code');
      setResendIn(RESEND_DELAY);
    });

  const submitCode = (value = code) =>
    run(async () => {
      if (!/^\d{6}$/.test(value)) throw new ApiError(400, 'validation_failed', 'Le code contient 6 chiffres.');
      await verifyCode(email.trim(), value);
      // Signed in, the navigation leaves this page for the home page; the page that asked goes on top, so Retour leads home.
      const back = returnPath(retour);
      if (back !== undefined) {
        router.replace('/');
        router.push(back);
      }
    });

  return (
    <AuthLayout
      footer={
        <Paragraph style={styles.footer}>
          Pas d'adresse email ? L'accueil réserve pour vous au{' '}
          <Text role="link" style={styles.phone} onPress={() => Linking.openURL('tel:+3223553324')}>
            02 355 33 24
          </Text>
          .
        </Paragraph>
      }
    >
      {/* Opened directly by URL there is no history: go to the home page instead. */}
      <LinkButton label="Retour à l'accueil" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <Tag label="Aqualine · Réservations" />

      {step === 'email' ? (
        <>
          <View style={styles.heading}>
            <Title>Connexion</Title>
            <Paragraph>Entrez votre adresse email. Nous vous envoyons un code à 6 chiffres : pas de mot de passe à retenir.</Paragraph>
          </View>
          <View style={styles.fields}>
            <TextField
              label="Adresse email"
              value={email}
              onChangeText={setEmail}
              placeholder="prenom.nom@exemple.be"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              textContentType="emailAddress"
              autoFocus
              returnKeyType="send"
              onSubmitEditing={requestCode}
              error={error}
            />
            <Button label="Recevoir mon code" onPress={requestCode} loading={busy} />
          </View>
          <Paragraph style={styles.note}>Première visite ? Le même email crée votre compte.</Paragraph>
        </>
      ) : (
        <>
          <View style={styles.heading}>
            <Title>Votre code</Title>
            <Paragraph>
              Envoyé à <Text style={styles.strong}>{email.trim()}</Text>. Il reste valable 10 minutes.
            </Paragraph>
          </View>
          <View style={styles.fields}>
            <TextField
              label="Code à 6 chiffres"
              value={code}
              onChangeText={(value) => {
                const digits = value.replace(/\D/g, '').slice(0, 6);
                setCode(digits);
                // Sent as soon as it is complete, typed or pasted, like in the app.
                if (digits.length === 6 && digits !== code && !busy) submitCode(digits);
              }}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={6}
              ref={codeInput}
              returnKeyType="done"
              onSubmitEditing={() => !busy && submitCode()}
              style={styles.code}
              error={error}
            />
            <Button label="Se connecter" onPress={() => submitCode()} loading={busy} />
          </View>
          <View style={styles.links}>
            {resendIn > 0 ? (
              <Paragraph style={styles.note}>Renvoyer le code dans {resendIn} s</Paragraph>
            ) : (
              <LinkButton label="Renvoyer le code" onPress={requestCode} />
            )}
            <LinkButton
              label="Changer d'adresse"
              onPress={() => {
                setError(undefined);
                setStep('email');
              }}
            />
          </View>
        </>
      )}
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
  note: {
    fontSize: 14,
  },
  strong: {
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  code: {
    fontFamily: fonts.semibold,
    fontSize: 24,
    letterSpacing: 10,
    color: colors.primary,
  },
  links: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: space.xl,
  },
  footer: {
    maxWidth: 432,
    fontSize: 13,
    lineHeight: 20,
  },
  phone: {
    fontFamily: fonts.semibold,
    color: colors.primary,
    textDecorationLine: 'underline',
  },
});
