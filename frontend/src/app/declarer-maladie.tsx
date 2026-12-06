import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { AppHeader } from '../components/AppHeader';
import { Button } from '../components/Button';
import { CartButtonSpacer } from '../components/CartButton';
import { DateField } from '../components/DateField';
import { EmptyState } from '../components/EmptyState';
import { LinkButton } from '../components/LinkButton';
import { Paragraph } from '../components/Paragraph';
import { Tag } from '../components/Tag';
import { Title } from '../components/Title';
import { Day, toLongDate, today } from '../utils/dates';
import { colors, fonts, sizes, space } from '../theme';

const WIDE = 900;
// In the app the native header carries the title and the back button.
const APP = Platform.OS !== 'web';
const MAX_WIDTH = 1200;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const FILE_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];

const steps = [
  'Vous envoyez le certificat.',
  'Kineline vérifie le certificat, puis vous confirme la durée par email.',
  'La date de fin de vos cartes est reculée une fois la demande acceptée. Le certificat est ensuite supprimé, au plus tard après 3 mois.',
];

type Card = { id: number; activite: string; formule: string; seancesRestantes: number | null; dateFin: string | null };

type DeclaredCard = { abonnementId: number; activite: string; semaines: number; dateFin: string | null };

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
  const { bottom } = useSafeAreaInsets();
  const [cards, setCards] = useState<Card[]>();
  const [loadError, setLoadError] = useState<string>();
  const [cardIds, setCardIds] = useState<number[]>([]);
  const [start, setStart] = useState<Day | null>(null);
  const [end, setEnd] = useState<Day | null>(null);
  const [file, setFile] = useState<DocumentPicker.DocumentPickerAsset>();
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [declared, setDeclared] = useState<DeclaredCard[]>();

  useEffect(() => {
    api<Card[]>('/suspensions/cards').then(
      (list) => {
        setCards(list);
        // One illness usually stops every activity: all cards are selected, the client unticks the others.
        setCardIds(list.map((card) => card.id));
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
    const next: Record<string, string> = {};
    if (cardIds.length === 0) next.cards = 'Choisissez au moins une carte.';
    if (start === null) next.start = "Indiquez le premier jour d'absence.";
    if (end === null) next.end = "Indiquez le dernier jour d'absence.";
    else if (start !== null && end < start) next.end = 'La date de fin doit suivre la date de début.';
    if (file === undefined) next.file = 'Ajoutez votre certificat médical.';
    else if (file.size !== undefined && file.size > MAX_FILE_BYTES) next.file = 'Le fichier dépasse 10 Mo.';
    if (!consent) next.consent = 'Cochez la case pour envoyer le certificat.';
    setErrors(next);
    setFormError(undefined);
    if (Object.keys(next).length > 0 || file === undefined || start === null || end === null) return;

    const form = new FormData();
    cardIds.forEach((id) => form.append('abonnementIds', String(id)));
    form.append('dateDebut', start);
    form.append('dateFin', end);
    form.append('consentement', 'true');
    // The web gives a File; React Native uploads the file behind `uri`.
    form.append('certificat', file.file ?? ({ uri: file.uri, name: file.name, type: file.mimeType } as unknown as Blob));

    setBusy(true);
    try {
      const result = await api<{ cartes: DeclaredCard[] }>('/suspensions', { method: 'POST', body: form });
      setDeclared(result.cartes);
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  const showForm = declared === undefined && cards !== undefined && cards.length > 0;
  const submitButton = <Button label="Envoyer le certificat" onPress={submit} loading={busy} />;

  return (
    <View style={styles.root}>
      <AppHeader />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.page, styles.content]}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
      >
        {!APP && <LinkButton label="Retour" onPress={back} />}

        {declared !== undefined ? (
          <View style={styles.form}>
            <Tag label="Suspension" />
            <Title>Demande envoyée</Title>
            <View>
              {declared.map((card) => (
                <View key={card.abonnementId} style={styles.declared}>
                  <Text style={styles.declaredTitle}>{card.activite}</Text>
                  <Text style={styles.declaredText}>
                    {card.semaines} {card.semaines > 1 ? 'semaines demandées' : 'semaine demandée'}
                    {card.dateFin !== null && `. Valable jusqu'au ${toLongDate(card.dateFin)} en attendant la vérification.`}
                  </Text>
                </View>
              ))}
            </View>
            <Paragraph>Kineline vérifie votre certificat. Votre carte est prolongée dès que la demande est acceptée, et vous recevez un email.</Paragraph>
            <View style={styles.inlineButton}>
              <Button label="Voir mes cartes" onPress={() => router.replace('/mes-cartes')} />
            </View>
          </View>
        ) : loadError !== undefined && APP ? (
          <EmptyState picture="offline" title="Cartes indisponibles" text={loadError} />
        ) : loadError !== undefined ? (
          <Paragraph role="alert">{loadError}</Paragraph>
        ) : cards === undefined ? (
          <ActivityIndicator color={colors.primary} />
        ) : cards.length === 0 && APP ? (
          <EmptyState
            picture="wallet"
            title="Aucune carte en cours"
            text="Une maladie prolonge une carte déjà commencée. Une carte pas encore utilisée ne perd pas de temps : elle démarre à votre première réservation."
          >
            <Button label="Revenir" variant="secondary" onPress={back} />
          </EmptyState>
        ) : cards.length === 0 ? (
          <View style={styles.form}>
            <Tag label="Suspension" />
            <Title>Aucune carte en cours</Title>
            <Paragraph>
              Une suspension prolonge une carte déjà commencée. Vous n'en avez pas pour le moment. Une carte pas encore utilisée ne perd pas de
              temps : elle démarre à votre première réservation.
            </Paragraph>
          </View>
        ) : (
          <View style={[styles.columns, wide && styles.columnsWide]}>
            <View style={styles.form}>
              {!APP && <Tag label="Suspension" />}
              {!APP && <Title>Déclarer une maladie</Title>}
              <Paragraph style={wide && styles.lead}>
                Envoyez votre certificat médical. Une fois la demande acceptée, la date de fin de chaque carte cochée est reculée du nombre
                de semaines d'absence.
              </Paragraph>

              <View role="group" accessibilityLabel={cards.length > 1 ? 'Cartes concernées' : 'Carte concernée'} style={styles.field}>
                <Text style={styles.label}>{cards.length > 1 ? 'Cartes concernées' : 'Carte concernée'}</Text>
                {cards.map((card) => {
                  const selected = cardIds.includes(card.id);
                  return (
                    <Pressable
                      key={card.id}
                      accessibilityRole="checkbox"
                      aria-checked={selected}
                      onPress={() => setCardIds(selected ? cardIds.filter((id) => id !== card.id) : [...cardIds, card.id])}
                      style={[styles.choice, selected && styles.choiceSelected]}
                    >
                      <View style={[styles.box, selected && styles.boxChecked]}>{selected && <View style={styles.boxMark} />}</View>
                      <Text style={styles.choiceText}>{cardLabel(card)}</Text>
                    </Pressable>
                  );
                })}
                {errors.cards !== undefined && (
                  <Text role="alert" style={styles.error}>
                    {errors.cards}
                  </Text>
                )}
              </View>

              <View style={[styles.dates, wide && styles.datesWide]}>
                <View style={styles.date}>
                  <DateField label="Du" value={start} onChange={setStart} initialDate={today()} error={errors.start} />
                </View>
                <View style={styles.date}>
                  <DateField label="Au" value={end} onChange={setEnd} minimumDate={start ?? undefined} initialDate={start ?? today()} error={errors.end} />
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
                  aria-checked={consent}
                  onPress={() => setConsent(!consent)}
                  style={styles.consent}
                >
                  <View style={[styles.box, consent && styles.boxChecked]}>{consent && <View style={styles.boxMark} />}</View>
                  <Text style={styles.consentText}>J'accepte que Kineline conserve ce certificat le temps de le vérifier, 3 mois au plus.</Text>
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
              {wide ? <View style={styles.inlineButton}>{submitButton}</View> : <Text style={styles.small}>Vos cartes sont prolongées une fois le certificat vérifié.</Text>}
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
        <CartButtonSpacer />
      </ScrollView>

      {showForm && !wide && <View style={[styles.bottomBar, APP && { paddingBottom: space.m + bottom }]}>{submitButton}</View>}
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
  choiceText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.text,
  },
  declared: {
    gap: space.xs,
    paddingVertical: space.m,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  declaredTitle: {
    fontFamily: fonts.bold,
    fontSize: 17,
    color: colors.text,
  },
  declaredText: {
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.muted,
  },
  dates: {
    gap: space.m,
  },
  datesWide: {
    flexDirection: 'row',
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
