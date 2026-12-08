import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { Button } from '../components/Button';
import { CodeInput } from '../components/CodeInput';
import { LinkButton } from '../components/LinkButton';
import { Logo } from '../components/Logo';
import { Paragraph } from '../components/Paragraph';
import { TextField } from '../components/TextField';
import { Title } from '../components/Title';
import { colors, fonts, space } from '../theme';
import { returnPath } from '../utils/returnPath';

const RESEND_DELAY = 60;
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// The phone version of the sign-in: the email, then a six-box code that is checked as soon as it is complete.
export default function Login() {
  const router = useRouter();
  const { sendCode, verifyCode } = useAuth();
  const { retour } = useLocalSearchParams<{ retour?: string }>();
  const { top, bottom } = useSafeAreaInsets();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const address = email.trim();

  useEffect(() => {
    if (resendIn === 0) return;
    const timer = setTimeout(() => setResendIn(resendIn - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  const requestCode = async () => {
    if (!EMAIL_PATTERN.test(address) || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await sendCode(address);
      setCode('');
      setStep('code');
      setResendIn(RESEND_DELAY);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.');
    } finally {
      setBusy(false);
    }
  };

  // Once signed in, the navigation leaves this screen by itself; the screen that asked goes on top of the home one, so Retour leads home.
  const checkCode = async (complete: string) => {
    setBusy(true);
    setError(undefined);
    try {
      await verifyCode(address, complete);
      const back = returnPath(retour);
      if (back !== undefined) {
        router.replace('/');
        router.push(back);
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.');
      setCode('');
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[styles.page, { paddingTop: top + space.xxl, paddingBottom: bottom + space.xl }]}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <Logo height={30} />

      {step === 'email' ? (
        <View style={styles.step}>
          <View style={styles.heading}>
            <Title>Connexion</Title>
            <Paragraph>Nous vous envoyons un code par email. Pas de mot de passe à retenir.</Paragraph>
          </View>
          <TextField
            label="Adresse email"
            value={email}
            onChangeText={(value) => {
              setEmail(value);
              setError(undefined);
            }}
            placeholder="prenom.nom@exemple.be"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            autoFocus
            returnKeyType="send"
            enablesReturnKeyAutomatically
            onSubmitEditing={requestCode}
            error={error}
          />
          <Button label="Recevoir mon code" onPress={requestCode} loading={busy} disabled={!EMAIL_PATTERN.test(address)} />
          <Text style={styles.note}>Première visite ? Le même email crée votre compte.</Text>
        </View>
      ) : (
        <View style={styles.step}>
          <View style={styles.heading}>
            <Title>Entrez le code</Title>
            <Paragraph>
              Envoyé à <Text style={styles.strong}>{address}</Text>. Il reste valable 10 minutes.
            </Paragraph>
          </View>
          <CodeInput
            value={code}
            onChange={(value) => {
              setCode(value);
              if (value !== '') setError(undefined);
            }}
            onComplete={checkCode}
            invalid={error !== undefined}
            disabled={busy}
          />
          {busy ? (
            <View style={styles.checking}>
              <ActivityIndicator color={colors.primary} />
              <Text style={styles.note}>Vérification…</Text>
            </View>
          ) : error !== undefined ? (
            <Text role="alert" style={styles.error}>
              {error}
            </Text>
          ) : (
            <Text style={styles.note}>Pas reçu ? Regardez dans vos courriers indésirables.</Text>
          )}
          <View style={styles.links}>
            {resendIn > 0 ? (
              <Text style={styles.waiting}>Renvoyer le code dans {resendIn} s</Text>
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
        </View>
      )}

      <Text style={styles.help}>
        Pas d'adresse email ? L'accueil réserve pour vous au{' '}
        <Text role="link" style={styles.phone} onPress={() => Linking.openURL('tel:+3223553324')}>
          02 355 33 24
        </Text>
        .
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  page: {
    flexGrow: 1,
    gap: space.xxl,
    paddingHorizontal: space.xl,
  },
  step: {
    flexGrow: 1,
    gap: space.l,
  },
  heading: {
    gap: space.s,
  },
  strong: {
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  note: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  checking: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
  },
  error: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.error,
  },
  links: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  waiting: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.muted,
  },
  help: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 20,
    color: colors.muted,
  },
  phone: {
    fontFamily: fonts.semibold,
    color: colors.primary,
    textDecorationLine: 'underline',
  },
});
