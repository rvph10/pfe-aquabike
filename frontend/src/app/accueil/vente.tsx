import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, ViewStyle } from 'react-native';

import { api, ApiError } from '../../api/client';
import { ActivityTabs } from '../../components/ActivityTabs';
import { Button } from '../../components/Button';
import { ClientSearch, ClientSummary, describeClient } from '../../components/ClientSearch';
import { LinkButton } from '../../components/LinkButton';
import { MoneyField } from '../../components/MoneyField';
import { PageHeader } from '../../components/PageHeader';
import { Paragraph } from '../../components/Paragraph';
import { StaffLayout } from '../../components/StaffLayout';
import { Tag } from '../../components/Tag';
import { Title } from '../../components/Title';
import type { ActiviteFormules, Formule as FormuleOnSale } from '../../data/formules';
import { isActive } from '../../components/isActive';
import { colors, fonts, sizes, space } from '../../theme';
import { centsOf, formatPrice } from '../../utils/prices';

const WIDE = 1100;
// About four passes and a half: the cut one shows the list goes on, and a long list keeps the payment step in sight.
const OPTIONS_MAX_HEIGHT = 380;

type Formule = FormuleOnSale & { activite: string };

type Method = 'especes' | 'qr_code';

// `en_file`: the client already has a pass for this activity, this one starts after it.
type Sale = { abonnementId: number; statut: 'actif' | 'en_file' };

type ClientDetail = { id: string; nom: string; prenom: string; dateNaissance: string; email: string | null; actif: boolean };

const methods: { key: Method; label: string }[] = [
  { key: 'especes', label: 'Espèces' },
  { key: 'qr_code', label: 'QR code' },
];

function validity(formule: Formule): string {
  return `Valable ${formule.validiteSemaines} semaines à partir de la première réservation`;
}

// B4: sell a pass at the front desk, paid in cash or by QR code (there is no card terminal).
export default function SaleScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ client?: string }>();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;

  const [client, setClient] = useState<ClientSummary | null>(null);
  const [formules, setFormules] = useState<Formule[]>();
  const [activity, setActivity] = useState<string>();
  const [formule, setFormule] = useState<Formule | null>(null);
  const [method, setMethod] = useState<Method>('especes');
  const [received, setReceived] = useState('');
  const [loadError, setLoadError] = useState<string>();
  const [clientError, setClientError] = useState<string>();
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [sale, setSale] = useState<Sale | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<ActiviteFormules[]>('/formules', { signal: controller.signal }).then(
      (data) => {
        setFormules(data.flatMap((a) => a.formules.map((f) => ({ ...f, activite: a.nom }))));
        setActivity(data[0]?.nom);
      },
      (failure: ApiError) => {
        if (!controller.signal.aborted) setLoadError(failure.message);
      },
    );
    return () => controller.abort();
  }, []);

  // Opened from a client's record: that client is already chosen.
  useEffect(() => {
    if (params.client === undefined) return;
    const controller = new AbortController();
    api<ClientDetail>(`/clients/${params.client}`, { signal: controller.signal }).then(
      (data) => {
        setClient({ id: data.id, nom: data.nom, prenom: data.prenom, dateNaissance: data.dateNaissance, sansCompte: data.email === null, actif: data.actif });
        setClientError(undefined);
      },
      (failure: ApiError) => {
        if (!controller.signal.aborted) setClientError(failure.message);
      },
    );
    return () => controller.abort();
  }, [params.client]);

  const activities = [...new Set(formules?.map((f) => f.activite))];
  const choices = formules?.filter((f) => f.activite === activity) ?? [];
  // Cash is counted in cents: 120.3 - 105 must show 15,30, not 15.299999999999997.
  const receivedCents = centsOf(received);
  const change = receivedCents === null || formule === null ? null : receivedCents - Math.round(formule.prix * 100);
  const unreadableCash = method === 'especes' && received.trim() !== '' && receivedCents === null;
  const missingCash = method === 'especes' && change !== null && change < 0;

  // What was missing at the last press is no longer true once the employee changes something.
  useEffect(() => setFormError(undefined), [client, formule, method, received]);

  async function cashIn() {
    if (busy) return;
    // The button stays active: a press says what is still missing, next to it.
    const missing =
      client === null && formule === null
        ? 'Choisissez le client et la formule.'
        : client === null
          ? 'Choisissez le client.'
          : formule === null
            ? 'Choisissez une formule.'
            : unreadableCash
              ? 'Corrigez le montant reçu.'
              : missingCash
                ? 'Le montant reçu ne couvre pas le total.'
                : undefined;
    setFormError(missing);
    if (missing !== undefined || client === null || formule === null) return;
    setBusy(true);
    try {
      setSale(await api<Sale>('/ventes', { method: 'POST', body: { clientId: client.id, formuleId: formule.id, moyen: method } }));
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  function restart() {
    setSale(null);
    setClient(null);
    setFormule(null);
    setMethod('especes');
    setReceived('');
    router.setParams({ client: undefined });
  }

  if (sale !== null && client !== null && formule !== null) {
    return (
      <StaffLayout active="vente">
        <View style={styles.done}>
          {sale.statut === 'en_file' ? <Tag label="Prochaine carte" tone="neutral" /> : <Tag label="Carte en cours" />}
          <Title>Vente enregistrée</Title>
          <Paragraph>
            {formule.activite} · {formule.nom} pour {client.prenom} {client.nom}.{' '}
            {sale.statut === 'en_file'
              ? `Elle démarre quand sa carte ${formule.activite.toLowerCase()} actuelle est épuisée ou expirée.`
              : `${validity(formule)}.`}
          </Paragraph>
          <View style={styles.doneButtons}>
            <View style={styles.cell}>
              <Button label="Voir la fiche client" onPress={() => router.navigate({ pathname: '/accueil/clients', params: { id: client.id } })} />
            </View>
            <View style={styles.cell}>
              <Button label="Nouvelle vente" variant="secondary" onPress={restart} />
            </View>
          </View>
        </View>
      </StaffLayout>
    );
  }

  return (
    <StaffLayout active="vente">
      <PageHeader title="Vente">
        <Paragraph>Espèces ou QR code : il n'y a pas de terminal de paiement à l'accueil.</Paragraph>
      </PageHeader>

      <View style={[styles.layout, wide && styles.layoutWide]}>
        <View style={styles.steps}>
          <Step number={1} title="Client" />
          {client === null ? (
            <View style={styles.search}>
              {clientError !== undefined && (
                <Text role="alert" style={styles.error}>
                  {clientError}
                </Text>
              )}
              <ClientSearch autoFocus onSelect={setClient} />
              <LinkButton label="Créer une fiche client" onPress={() => router.push('/accueil/nouveau-client')} />
            </View>
          ) : (
            <View style={styles.chosen}>
              <View style={styles.chosenText}>
                <Text style={styles.strong}>
                  {client.prenom} {client.nom}
                </Text>
                <Text style={styles.small}>{describeClient(client)}</Text>
              </View>
              <LinkButton label="Changer" onPress={() => setClient(null)} />
            </View>
          )}

          <Step number={2} title="Formule" />
          {loadError !== undefined ? (
            <Text role="alert" style={styles.error}>
              {loadError}
            </Text>
          ) : formules === undefined ? (
            <Paragraph>Chargement des formules…</Paragraph>
          ) : (
            <>
              <ActivityTabs
                activities={activities}
                value={activity}
                onChange={(name) => {
                  setActivity(name);
                  setFormule(null);
                }}
              />
              <ScrollView style={styles.optionsScroll}>
                <View role="radiogroup" accessibilityLabel="Formules" style={styles.options}>
                  {choices.map((choice) => {
                    const checked = choice.id === formule?.id;
                    return (
                      <Pressable
                        key={choice.id}
                        accessibilityRole="radio"
                        aria-checked={checked}
                        onPress={() => setFormule(choice)}
                        style={(state) => [styles.option, checked ? styles.optionChecked : isActive(state) && styles.optionHovered]}
                      >
                        <View style={styles.check}>{checked && <View style={styles.checkMark} />}</View>
                        <View style={styles.optionText}>
                          <Text style={styles.strong}>{choice.nom}</Text>
                          <Text style={styles.small}>{validity(choice)}</Text>
                        </View>
                        <Text style={styles.price}>{formatPrice(choice.prix)}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>
            </>
          )}

          <Step number={3} title="Paiement" />
          <View role="radiogroup" accessibilityLabel="Moyen de paiement" style={styles.methods}>
            {methods.map((item) => {
              const checked = item.key === method;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="radio"
                  aria-checked={checked}
                  onPress={() => setMethod(item.key)}
                  style={(state) => [styles.method, checked ? styles.chipChecked : isActive(state) && styles.chipHovered]}
                >
                  <Text style={[styles.methodLabel, checked && styles.chipLabelChecked]}>{item.label}</Text>
                </Pressable>
              );
            })}
          </View>
          {method === 'especes' ? (
            <View style={styles.cash}>
              <View style={styles.received}>
                <MoneyField
                  label="Montant reçu"
                  value={received}
                  onChange={setReceived}
                  onSubmitEditing={cashIn}
                  error={unreadableCash ? 'Indiquez un montant, par exemple 120 ou 12,50.' : undefined}
                />
              </View>
              {change !== null && (
                <View>
                  <Text style={styles.small}>{change < 0 ? 'Il manque' : 'À rendre'}</Text>
                  <Text style={styles.change}>{formatPrice(Math.abs(change) / 100)}</Text>
                </View>
              )}
            </View>
          ) : (
            <View style={styles.qr}>
              <Text style={styles.strong}>Le client paie avec son app bancaire</Text>
              <Paragraph>Validez seulement quand le paiement apparaît sur le compte du centre.</Paragraph>
            </View>
          )}
        </View>

        <View style={[styles.summary, wide && styles.summaryWide, wide && sticky]}>
          <Text role="heading" style={styles.subtitle}>
            Récapitulatif
          </Text>
          {formule === null ? (
            <Text style={styles.small}>Choisissez une formule.</Text>
          ) : (
            <View>
              <Text style={styles.strong}>
                {formule.activite} · {formule.nom}
              </Text>
              <Text style={styles.small}>{validity(formule)}</Text>
              {client !== null && (
                <Text style={styles.small}>
                  Pour {client.prenom} {client.nom}
                </Text>
              )}
            </View>
          )}
          {formule !== null && (
            <View style={styles.total}>
              <Text style={styles.totalLabel}>Total</Text>
              <Text style={styles.totalAmount}>{formatPrice(formule.prix)}</Text>
            </View>
          )}
          {formError !== undefined && (
            <Text role="alert" style={styles.error}>
              {formError}
            </Text>
          )}
          <Button
            label={method === 'qr_code' ? 'Paiement reçu' : formule === null ? 'Encaisser' : `Encaisser ${formatPrice(formule.prix)}`}
            onPress={cashIn}
            loading={busy}
          />
          <Text style={styles.small}>La formule apparaît sur la fiche client. Si le client a déjà une carte de cette activité, elle démarre après celle-ci.</Text>
        </View>
      </View>
    </StaffLayout>
  );
}

function Step({ number, title }: { number: number; title: string }) {
  return (
    <View style={styles.step}>
      <Text style={styles.stepNumber}>{number}</Text>
      <Text role="heading" style={styles.subtitle}>
        {title}
      </Text>
    </View>
  );
}

// The summary stays in view while the steps scroll, so the amount is checked against it.
// React Native has no sticky position: only the web build gets it, straight to CSS.
const sticky = Platform.OS === 'web' ? ({ position: 'sticky', top: space.xl } as unknown as ViewStyle) : undefined;

const styles = StyleSheet.create({
  layout: {
    gap: space.xxl,
  },
  layoutWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  steps: {
    flex: 1,
    minWidth: 0,
    gap: space.xl,
  },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
  },
  stepNumber: {
    width: 32,
    height: 32,
    lineHeight: 32,
    textAlign: 'center',
    backgroundColor: colors.primary,
    fontFamily: fonts.extrabold,
    fontSize: 15,
    color: colors.surface,
  },
  subtitle: {
    fontFamily: fonts.extrabold,
    fontSize: 17,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  search: {
    maxWidth: 480,
    gap: space.s,
  },
  chosen: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.m,
    padding: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  chosenText: {
    flexShrink: 1,
  },
  strong: {
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.text,
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 21,
    color: colors.muted,
  },
  chipChecked: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  chipHovered: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceAlt,
  },
  chipLabelChecked: {
    color: colors.surface,
  },
  optionsScroll: {
    maxHeight: OPTIONS_MAX_HEIGHT,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  options: {
    gap: space.xs,
    padding: space.s,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: sizes.touch,
    paddingVertical: space.m,
    paddingHorizontal: space.l,
    borderWidth: sizes.border,
    borderColor: 'transparent',
  },
  optionChecked: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceAlt,
  },
  optionHovered: {
    backgroundColor: colors.surfaceAlt,
  },
  check: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: sizes.border,
    borderColor: colors.primary,
  },
  checkMark: {
    width: 10,
    height: 10,
    backgroundColor: colors.primary,
  },
  optionText: {
    flex: 1,
  },
  price: {
    fontFamily: fonts.extrabold,
    fontSize: 20,
    color: colors.primary,
  },
  methods: {
    flexDirection: 'row',
    gap: space.s,
  },
  method: {
    flex: 1,
    height: sizes.control,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  methodLabel: {
    fontFamily: fonts.bold,
    fontSize: 15,
    color: colors.primary,
  },
  cash: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    gap: space.xl,
  },
  received: {
    width: 200,
  },
  change: {
    fontFamily: fonts.extrabold,
    fontSize: 28,
    color: colors.primary,
  },
  qr: {
    gap: space.s,
    padding: space.xl,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  summary: {
    gap: space.m,
    padding: space.xl,
    backgroundColor: colors.surfaceAlt,
  },
  summaryWide: {
    width: 360,
  },
  total: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    paddingTop: space.m,
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
  },
  totalLabel: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.text,
  },
  totalAmount: {
    fontFamily: fonts.extrabold,
    fontSize: 32,
    color: colors.primary,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
  done: {
    maxWidth: 640,
    gap: space.xl,
  },
  doneButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.m,
  },
  cell: {
    flexGrow: 1,
    flexBasis: 240,
  },
});
