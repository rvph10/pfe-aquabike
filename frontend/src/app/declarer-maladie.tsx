import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { Button } from '../components/Button';
import { LinkButton } from '../components/LinkButton';
import { Logo } from '../components/Logo';
import { Paragraph } from '../components/Paragraph';
import { Tag } from '../components/Tag';
import { TextField } from '../components/TextField';
import { Title } from '../components/Title';
import { toIsoDate } from '../dates';
import { colors, fonts, sizes, space } from '../theme';

const WIDE = 900;
const MAX_WIDTH = 1200;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const FILE_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];

const steps = ['Vous envoyez le certificat.', 'Le centre vérifie la demande.', 'Vous recevez la réponse par email, avec la nouvelle date de fin.'];

type Card = { id: number; activite: string; formule: string; seancesRestantes: number | null; dateFin: string | null };

function cardLabel(card: Card) {
  const parts = [card.activite, card.formule];
  if (card.dateFin !== null) {
    const end = new Date(card.dateFin).toLocaleDateString('fr-BE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    parts.push(`jusqu'au ${end}`);
  }
  return parts.join(' · ');
}

export default function DeclareIllness() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const [cards, setCards] = useState<Card[]>();
  const [loadError, setLoadError] = useState<string>();
  const [cardId, setCardId] = useState<number>();
  const [debut, setDebut] = useState('');
  const [fin, setFin] = useState('');
  const [file, setFile] = useState<DocumentPicker.DocumentPickerAsset>();
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    api<Card[]>('/suspensions/cards').then(
      (list) => {
        setCards(list);
        setCardId(list[0]?.id);
      },
      (e) => setLoadError(e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.'),
    );
  }, []);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

  async function pickFile() {
    const result = await DocumentPicker.getDocumentAsync({ type: FILE_TYPES });
    if (!result.canceled) setFile(result.assets[0]);
  }

  async function submit() {
    const isoDebut = toIsoDate(debut);
    const isoFin = toIsoDate(fin);
    const next: Record<string, string> = {};
    if (isoDebut === null) next.debut = 'Format attendu : JJ/MM/AAAA.';
    if (isoFin === null) next.fin = 'Format attendu : JJ/MM/AAAA.';
    else if (isoDebut !== null && isoFin < isoDebut) next.fin = 'La date de fin doit suivre la date de début.';
    if (file === undefined) next.file = 'Ajoutez votre certificat médical.';
    else if (file.size !== undefined && file.size > MAX_FILE_BYTES) next.file = 'Le fichier dépasse 10 Mo.';
    if (!consent) next.consent = 'Cochez la case pour envoyer la demande.';
    setErrors(next);
    setFormError(undefined);
    if (Object.keys(next).length > 0 || cardId === undefined || file === undefined) return;

    const form = new FormData();
    form.append('abonnementId', String(cardId));
    form.append('dateDebut', isoDebut!);
    form.append('dateFin', isoFin!);
    form.append('consentement', 'true');
    // The web gives a File; React Native uploads the file behind `uri`.
    form.append('certificat', file.file ?? ({ uri: file.uri, name: file.name, type: file.mimeType } as unknown as Blob));

    setBusy(true);
    try {
      await api('/suspensions', { method: 'POST', body: form });
      setSent(true);
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  const showForm = !sent && cards !== undefined && cards.length > 0;
  const submitButton = <Button label="Envoyer la demande" onPress={submit} loading={busy} />;

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View style={styles.page}>
          <Logo height={wide ? 32 : 24} />
        </View>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={[styles.page, styles.content]} keyboardShouldPersistTaps="handled">
        <LinkButton label="Retour" onPress={back} />

        {sent ? (
          <View style={styles.form}>
            <Tag label="Suspension" />
            <Title>Demande envoyée</Title>
            <Paragraph>Le centre vérifie votre certificat. Vous recevrez la réponse par email.</Paragraph>
            <View style={styles.inlineButton}>
              <Button label="Retour à l'accueil" onPress={() => router.replace('/')} />
            </View>
          </View>
        ) : loadError !== undefined ? (
          <Paragraph role="alert">{loadError}</Paragraph>
        ) : cards === undefined ? (
          <ActivityIndicator color={colors.primary} />
        ) : cards.length === 0 ? (
          <View style={styles.form}>
            <Tag label="Suspension" />
            <Title>Aucune carte en cours</Title>
            <Paragraph>Une suspension prolonge une carte active. Vous n'en avez pas pour le moment.</Paragraph>
          </View>
        ) : (
          <View style={[styles.columns, wide && styles.columnsWide]}>
            <View style={styles.form}>
              <Tag label="Suspension" />
              <Title>Déclarer une maladie</Title>
              <Paragraph style={wide && styles.lead}>
                Envoyez votre certificat médical. Après validation par le centre, la date de fin de votre carte est reculée du nombre de semaines
                d'absence.
              </Paragraph>

              <View role="radiogroup" accessibilityLabel="Carte concernée" style={styles.field}>
                <Text style={styles.label}>Carte concernée</Text>
                {cards.map((card) => {
                  const selected = card.id === cardId;
                  return (
                    <Pressable
                      key={card.id}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      onPress={() => setCardId(card.id)}
                      style={[styles.choice, selected && styles.choiceSelected]}
                    >
                      <View style={styles.radio}>{selected && <View style={styles.radioDot} />}</View>
                      <Text style={styles.choiceText}>{cardLabel(card)}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.dates}>
                <View style={styles.date}>
                  <TextField label="Du" value={debut} onChangeText={setDebut} placeholder="jj/mm/aaaa" keyboardType="numbers-and-punctuation" error={errors.debut} />
                </View>
                <View style={styles.date}>
                  <TextField label="Au" value={fin} onChangeText={setFin} placeholder="jj/mm/aaaa" keyboardType="numbers-and-punctuation" error={errors.fin} />
                </View>
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>Certificat médical</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={file === undefined ? 'Choisir le certificat médical' : `Changer le certificat ${file.name}`}
                  onPress={pickFile}
                  style={[styles.drop, wide && styles.dropWide, errors.file !== undefined && styles.dropInvalid]}
                >
                  {file === undefined ? (
                    <>
                      <Text style={styles.dropTitle}>Choisir le fichier</Text>
                      <Text style={styles.small}>JPG, PNG ou PDF, 10 Mo maximum</Text>
                    </>
                  ) : (
                    <>
                      <Text style={styles.dropTitle} numberOfLines={1}>
                        {file.name}
                      </Text>
                      <Text style={styles.dropLink}>Changer de fichier</Text>
                    </>
                  )}
                </Pressable>
                {errors.file !== undefined && (
                  <Text role="alert" style={styles.error}>
                    {errors.file}
                  </Text>
                )}
              </View>

              <View style={styles.field}>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: consent }}
                  onPress={() => setConsent(!consent)}
                  style={styles.consent}
                >
                  <View style={[styles.box, consent && styles.boxChecked]}>{consent && <View style={styles.boxMark} />}</View>
                  <Text style={styles.consentText}>J'accepte que Kineline conserve ce certificat le temps de traiter ma demande. Il est supprimé ensuite.</Text>
                </Pressable>
                {errors.consent !== undefined && (
                  <Text role="alert" style={styles.error}>
                    {errors.consent}
                  </Text>
                )}
              </View>

              {formError !== undefined && (
                <Text role="alert" style={styles.error}>
                  {formError}
                </Text>
              )}
              {wide ? <View style={styles.inlineButton}>{submitButton}</View> : <Text style={styles.small}>Vous recevrez la réponse par email.</Text>}
            </View>

            {wide && (
              <View style={styles.aside}>
                <Text role="heading" style={styles.asideTitle}>
                  Comment ça marche
                </Text>
                {steps.map((step, index) => (
                  <Text key={step} style={styles.step}>
                    {index + 1}. {step}
                  </Text>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {showForm && !wide && <View style={styles.bottomBar}>{submitButton}</View>}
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
    paddingHorizontal: space.xl,
  },
  header: {
    paddingVertical: space.m,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  scroll: {
    flex: 1,
  },
  content: {
    gap: space.l,
    paddingVertical: space.xl,
  },
  columns: {
    gap: space.xxxl,
  },
  columnsWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  form: {
    flex: 1,
    maxWidth: 680,
    gap: space.l,
  },
  lead: {
    fontSize: 17,
    lineHeight: 26,
  },
  field: {
    gap: space.s,
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
  },
  choice: {
    minHeight: sizes.control,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.l,
    paddingVertical: space.s,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  choiceSelected: {
    borderWidth: 2,
    borderColor: colors.primary,
  },
  radio: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: sizes.border,
    borderColor: colors.primary,
  },
  radioDot: {
    width: 12,
    height: 12,
    backgroundColor: colors.primary,
  },
  choiceText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.text,
  },
  dates: {
    flexDirection: 'row',
    gap: space.m,
  },
  date: {
    flex: 1,
  },
  drop: {
    height: 120,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s,
    paddingHorizontal: space.l,
    borderWidth: sizes.border,
    borderStyle: 'dashed',
    borderColor: colors.primary,
  },
  dropWide: {
    height: 140,
  },
  dropInvalid: {
    borderColor: colors.error,
  },
  dropTitle: {
    fontFamily: fonts.bold,
    fontSize: 15,
    color: colors.primary,
  },
  dropLink: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
    textDecorationLine: 'underline',
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 22,
    color: colors.muted,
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
  inlineButton: {
    width: 320,
    maxWidth: '100%',
  },
  aside: {
    width: 360,
    gap: space.m,
    padding: space.xxl,
    backgroundColor: colors.surfaceAlt,
  },
  asideTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 17,
    lineHeight: 20,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  step: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 23,
    color: colors.text,
  },
  bottomBar: {
    paddingHorizontal: space.xl,
    paddingVertical: space.m,
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
});
