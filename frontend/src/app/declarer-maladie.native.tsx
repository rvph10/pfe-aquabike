import Ionicons from '@expo/vector-icons/Ionicons';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import { ReactNode, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, ApiError } from '../api/client';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { isActive } from '../components/isActive';
import { SuccessMark } from '../components/SuccessMark';
import { colors, fonts, radius, space } from '../theme';
import { Day, toLongDate, today } from '../utils/dates';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const FILE_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];

type Card = { id: number; activite: string; formule: string; seancesRestantes: number | null; dateFin: string | null };

type DeclaredCard = { abonnementId: number; activite: string; semaines: number; dateFin: string | null };

function toDate(day: Day): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
}

function toDay(date: Date): Day {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
}

// Expo's fetch sends a Blob, not the `{ uri, name, type }` object of React Native. Only XMLHttpRequest reads a file of the phone.
function readFile(uri: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.responseType = 'blob';
    request.onload = () => resolve(request.response);
    request.onerror = () => reject(new Error('Unreadable file'));
    request.open('GET', uri);
    request.send();
  });
}

// The phone version of the sick note (UC14): the cards, the days away and the certificate as grouped lines,
// the consent as a switch, and the one button at the bottom.
export default function DeclareIllness() {
  const router = useRouter();
  const { bottom } = useSafeAreaInsets();
  const [cards, setCards] = useState<Card[]>();
  const [loadError, setLoadError] = useState<string>();
  const [cardIds, setCardIds] = useState<number[]>([]);
  const [start, setStart] = useState<Day | null>(null);
  const [end, setEnd] = useState<Day | null>(null);
  const [file, setFile] = useState<DocumentPicker.DocumentPickerAsset>();
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string>();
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

  const back = () => (router.canGoBack() ? router.back() : router.replace('/mes-cartes'));

  async function pickFile() {
    const result = await DocumentPicker.getDocumentAsync({ type: FILE_TYPES });
    if (!result.canceled) setFile(result.assets[0]);
  }

  // Says what is still missing, one thing at a time, in the order of the page.
  function missing(): string | undefined {
    if (cardIds.length === 0) return 'Choisissez au moins une carte.';
    if (start === null) return "Indiquez le premier jour d'absence.";
    if (end === null) return "Indiquez le dernier jour d'absence.";
    if (end < start) return 'Le dernier jour doit suivre le premier.';
    if (file === undefined) return 'Ajoutez votre certificat médical.';
    if (file.size !== undefined && file.size > MAX_FILE_BYTES) return 'Le fichier dépasse 10 Mo.';
    if (!consent) return "Acceptez la conservation du certificat pour l'envoyer.";
    return undefined;
  }

  async function submit() {
    const problem = missing();
    setError(problem);
    if (problem !== undefined || file === undefined || start === null || end === null) return;

    const form = new FormData();
    cardIds.forEach((id) => form.append('abonnementIds', String(id)));
    form.append('dateDebut', start);
    form.append('dateFin', end);
    form.append('consentement', 'true');

    setBusy(true);
    try {
      const content = await readFile(file.uri);
      form.append('certificat', new Blob([content], { type: file.mimeType ?? content.type }), file.name);
      const result = await api<{ cartes: DeclaredCard[] }>('/suspensions', { method: 'POST', body: form });
      setDeclared(result.cartes);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  if (declared !== undefined) {
    return (
      <View style={styles.root}>
        <ScrollView contentContainerStyle={styles.page} contentInsetAdjustmentBehavior="automatic">
          <View style={styles.done} accessibilityLiveRegion="polite">
            <SuccessMark />
            <Text role="heading" style={styles.doneTitle}>
              {declared.length > 1 ? 'Cartes prolongées' : 'Carte prolongée'}
            </Text>
            <Text style={styles.doneText}>Vos réservations pendant votre absence sont annulées et vous sont rendues. Vous recevez un email de confirmation.</Text>
          </View>
          <Group>
            {declared.map((card, index) => (
              <Line
                key={card.abonnementId}
                last={index === declared.length - 1}
                title={card.activite}
                detail={`${card.semaines} ${card.semaines > 1 ? 'semaines ajoutées' : 'semaine ajoutée'}${
                  card.dateFin === null ? '' : ` · jusqu'au ${toLongDate(card.dateFin)}`
                }`}
              />
            ))}
          </Group>
        </ScrollView>
        <View style={[styles.bar, { paddingBottom: space.l + bottom }]}>
          <Button label="Voir mes cartes" onPress={() => router.replace('/mes-cartes')} />
        </View>
      </View>
    );
  }

  if (cards === undefined || cards.length === 0) {
    return (
      <ScrollView style={styles.root} contentContainerStyle={styles.page} contentInsetAdjustmentBehavior="automatic">
        {loadError !== undefined ? (
          <EmptyState picture="offline" title="Cartes indisponibles" text={loadError} />
        ) : cards === undefined ? (
          <ActivityIndicator color={colors.primary} style={styles.loading} />
        ) : (
          <EmptyState
            picture="wallet"
            title="Aucune carte en cours"
            text="Une maladie prolonge une carte déjà commencée. Une carte pas encore utilisée ne perd pas de temps : elle démarre à votre première réservation."
          >
            <Button label="Revenir" variant="secondary" onPress={back} />
          </EmptyState>
        )}
      </ScrollView>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.page} contentInsetAdjustmentBehavior="automatic">
        <Text style={styles.intro}>
          Envoyez votre certificat médical. Chaque carte cochée est prolongée tout de suite du nombre de semaines d'absence.
        </Text>

        <Group title={cards.length > 1 ? 'Cartes concernées' : 'Carte concernée'}>
          {cards.map((card, index) => {
            const selected = cardIds.includes(card.id);
            return (
              <Pressable
                key={card.id}
                accessibilityRole="checkbox"
                aria-checked={selected}
                onPress={() => setCardIds(selected ? cardIds.filter((id) => id !== card.id) : [...cardIds, card.id])}
                style={(state) => [styles.row, index < cards.length - 1 && styles.separator, isActive(state) && styles.rowActive]}
              >
                <View style={styles.rowText}>
                  <Text style={styles.value}>{card.activite}</Text>
                  <Text style={styles.detail}>
                    {card.formule}
                    {card.dateFin !== null && ` · jusqu'au ${toLongDate(card.dateFin)}`}
                  </Text>
                </View>
                <Ionicons
                  name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                  size={26}
                  color={selected ? colors.primary : colors.border}
                />
              </Pressable>
            );
          })}
        </Group>

        <Group title="Absence">
          <DateLine label="Du" value={start} onChange={setStart} />
          <DateLine label="Au" value={end} minimum={start ?? undefined} onChange={setEnd} last />
        </Group>

        <Group
          title="Certificat médical"
          footer="JPG, PNG ou PDF, 10 Mo maximum. Il est supprimé au plus tard 3 mois après l'envoi."
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={file === undefined ? 'Choisir le certificat médical' : `Changer le certificat ${file.name}`}
            onPress={pickFile}
            style={(state) => [styles.row, isActive(state) && styles.rowActive]}
          >
            <Ionicons name={file === undefined ? 'document-attach-outline' : 'document-text'} size={24} color={colors.primary} />
            <View style={styles.rowText}>
              <Text style={styles.value} numberOfLines={1}>
                {file === undefined ? 'Choisir le fichier' : file.name}
              </Text>
              {file !== undefined && <Text style={styles.detail}>Toucher pour changer de fichier</Text>}
            </View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        </Group>

        <Group>
          <View style={styles.row}>
            <Text style={[styles.rowText, styles.consent]}>
              J'accepte que Kineline conserve ce certificat le temps de le vérifier, 3 mois au plus.
            </Text>
            <Switch
              value={consent}
              onValueChange={setConsent}
              accessibilityLabel="Accepter la conservation du certificat"
              trackColor={{ true: colors.primary, false: colors.border }}
              thumbColor={colors.surface}
            />
          </View>
        </Group>

        {error !== undefined && (
          <Text role="alert" style={styles.error}>
            {error}
          </Text>
        )}
      </ScrollView>
      <View style={[styles.bar, { paddingBottom: space.l + bottom }]}>
        <Button label="Envoyer le certificat" onPress={submit} loading={busy} />
      </View>
    </View>
  );
}

// A day on one line; Android opens its calendar dialog, iOS unfolds its calendar under the line.
function DateLine({
  label,
  value,
  minimum,
  last = false,
  onChange,
}: {
  label: string;
  value: Day | null;
  minimum?: Day;
  last?: boolean;
  onChange: (day: Day) => void;
}) {
  const [open, setOpen] = useState(false);
  const options = {
    value: toDate(value ?? minimum ?? today()),
    mode: 'date' as const,
    minimumDate: minimum === undefined ? undefined : toDate(minimum),
  };

  const press = () => {
    if (Platform.OS === 'android') DateTimePickerAndroid.open({ ...options, onValueChange: (_, date) => onChange(toDay(date)) });
    else {
      if (value === null) onChange(minimum ?? today());
      setOpen(!open);
    }
  };

  return (
    <View style={!last && styles.separator}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={value === null ? `${label}, choisir une date` : `${label}, ${toLongDate(value)}`}
        aria-expanded={open}
        onPress={press}
        style={(state) => [styles.row, isActive(state) && styles.rowActive]}
      >
        <Text style={[styles.value, styles.rowText]}>{label}</Text>
        <Text style={[styles.date, value === null && styles.placeholder, open && styles.dateOpen]}>
          {value === null ? 'Choisir' : toLongDate(value)}
        </Text>
      </Pressable>
      {open && (
        <DateTimePicker
          {...options}
          display="inline"
          locale="fr-BE"
          accentColor={colors.primary}
          onValueChange={(_, date) => onChange(toDay(date))}
        />
      )}
    </View>
  );
}

function Group({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      {title !== undefined && (
        <Text role="heading" style={styles.sectionTitle}>
          {title}
        </Text>
      )}
      <View style={styles.group}>{children}</View>
      {footer !== undefined && <Text style={styles.footer}>{footer}</Text>}
    </View>
  );
}

function Line({ title, detail, last }: { title: string; detail: string; last: boolean }) {
  return (
    <View style={[styles.row, !last && styles.separator]}>
      <View style={styles.rowText}>
        <Text style={styles.value}>{title}</Text>
        <Text style={styles.detail}>{detail}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surfaceAlt,
  },
  page: {
    gap: space.xl,
    padding: space.l,
    paddingBottom: space.xxl,
  },
  loading: {
    paddingVertical: space.xxl,
  },
  intro: {
    paddingHorizontal: space.xs,
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 22,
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
    borderRadius: radius.l,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.m,
    paddingHorizontal: space.l,
  },
  separator: {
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
  value: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.text,
  },
  detail: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  date: {
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.text,
  },
  dateOpen: {
    color: colors.primary,
  },
  placeholder: {
    color: colors.muted,
  },
  chevron: {
    fontFamily: fonts.semibold,
    fontSize: 22,
    color: colors.muted,
  },
  consent: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 21,
    color: colors.text,
  },
  footer: {
    paddingHorizontal: space.xs,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 20,
    color: colors.muted,
  },
  error: {
    paddingHorizontal: space.xs,
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.error,
  },
  bar: {
    paddingTop: space.l,
    paddingHorizontal: space.l,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  done: {
    alignItems: 'center',
    gap: space.m,
    paddingTop: space.xl,
  },
  doneTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 28,
    color: colors.primary,
  },
  doneText: {
    fontFamily: fonts.regular,
    fontSize: 16,
    lineHeight: 24,
    color: colors.text,
    textAlign: 'center',
  },
});
