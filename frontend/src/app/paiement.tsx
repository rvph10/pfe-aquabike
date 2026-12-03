import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { useCart } from '../cart/CartProvider';
import { AppHeader } from '../components/AppHeader';
import { Button } from '../components/Button';
import { LinkButton } from '../components/LinkButton';
import { Paragraph } from '../components/Paragraph';
import { Tag } from '../components/Tag';
import { Title } from '../components/Title';
import { colors, fonts, sizes, space } from '../theme';

const WIDE = 900;
const MAX_WIDTH = 1200;

type Me = { email: string | null; nom: string | null; prenom: string | null };

type Method = 'bancontact' | 'carte';

const methods: { id: Method; label: string; detail: string }[] = [
  { id: 'bancontact', label: 'Bancontact', detail: "Avec l'app de votre banque ou votre carte Bancontact." },
  { id: 'carte', label: 'Carte bancaire', detail: 'Visa, Mastercard, Apple Pay ou Google Pay.' },
];

const steps = ['Panier', 'Récapitulatif', 'Paiement'];

// Step between the cart and the online payment: what the client is about to buy, then how to pay.
// Paying at the front desk happens entirely at the desk, so it is not offered here.
export default function Payment() {
  const router = useRouter();
  const cart = useCart();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const [me, setMe] = useState<Me>();
  const [meError, setMeError] = useState<string>();
  const [method, setMethod] = useState<Method | null>(null);
  const [notice, setNotice] = useState<string>();

  useEffect(() => {
    api<Me>('/me').then(setMe, (e) => setMeError(e instanceof ApiError ? e.message : 'Une erreur est survenue.'));
  }, []);

  // Opened by URL there is no history: go to the price list instead.
  const backToFormulas = () => (router.canGoBack() ? router.back() : router.navigate('/'));

  // Online payment is connected in the next step of the project.
  const pay = () => setNotice("Le paiement en ligne n'est pas encore disponible. Votre panier est gardé.");

  return (
    <View style={styles.root}>
      <AppHeader />
      <ScrollView style={styles.scroll} contentContainerStyle={[styles.page, styles.content]}>
        <LinkButton label="← Retour aux formules" onPress={backToFormulas} />
        <View role="list" accessibilityLabel="Étapes de la commande" style={styles.steps}>
          {steps.map((step, index) => {
            const current = index === 1;
            const done = index === 0;
            return (
              <View key={step} role="listitem" style={[styles.step, (current || done) && styles.stepReached]}>
                <Text style={[styles.stepNumber, current && styles.stepNumberCurrent]}>{done ? '✓' : index + 1}</Text>
                <Text style={[styles.stepLabel, current && styles.stepLabelCurrent]} accessibilityState={{ selected: current }}>
                  {step}
                </Text>
              </View>
            );
          })}
        </View>

        <View style={styles.heading}>
          <Tag label="Aqualine · Votre commande" />
          <Title>Récapitulatif</Title>
        </View>

        {cart.lines.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>Votre panier est vide</Text>
            <Paragraph>Choisissez une ou plusieurs formules avant de passer au paiement.</Paragraph>
            <View style={styles.emptyButton}>
              <Button label="Voir les formules" onPress={() => router.navigate('/')} />
            </View>
          </View>
        ) : (
          <View style={[styles.layout, wide && styles.layoutWide]}>
            <View style={[styles.column, wide && styles.main]}>
              <View style={styles.box}>
                <View style={styles.boxHeader}>
                  <Text style={styles.boxTitle}>Vos formules</Text>
                  <LinkButton label="Modifier mon panier" onPress={cart.open} />
                </View>
                {cart.lines.map((line) => (
                  <View key={line.formuleId} style={styles.line}>
                    <View style={styles.lineText}>
                      <Text style={styles.activity}>{line.activite}</Text>
                      <Text style={styles.name}>{line.nom}</Text>
                      <Text style={styles.small}>
                        {line.quantite} × {line.prix} €
                      </Text>
                    </View>
                    <Text style={styles.linePrice}>{line.prix * line.quantite} €</Text>
                  </View>
                ))}
                <View style={styles.subtotal}>
                  <Text style={styles.subtotalLabel}>
                    {cart.count === 1 ? '1 formule' : `${cart.count} formules`}
                  </Text>
                  <Text style={styles.subtotalPrice}>{cart.total} €</Text>
                </View>
              </View>

              <View style={styles.box}>
                <Text style={styles.boxTitle}>Au nom de</Text>
                {me !== undefined ? (
                  <View style={styles.holder}>
                    <Text style={styles.name}>{[me.prenom, me.nom].filter(Boolean).join(' ')}</Text>
                    {me.email !== null && <Text style={styles.small}>{me.email}</Text>}
                  </View>
                ) : meError !== undefined ? (
                  <Text role="alert" style={styles.error}>
                    {meError}
                  </Text>
                ) : (
                  <Text style={styles.small}>Chargement…</Text>
                )}
              </View>

              <View style={styles.facts}>
                <Fact title="Démarre à votre première réservation" text="La validité de chaque carte commence le jour où vous réservez votre première séance." />
                <Fact title="Une carte par activité" text="Chaque formule s'utilise pour l'activité indiquée, dans la limite de ses séances." />
              </View>
            </View>

            <View style={[styles.column, wide && styles.aside]}>
              <View style={styles.payment}>
                <Text style={[styles.boxTitle, styles.paymentTitle]}>Paiement en ligne</Text>
                <View style={styles.total}>
                  <Text style={styles.totalLabel}>Total à payer</Text>
                  <Text style={styles.totalPrice}>{cart.total} €</Text>
                </View>

                <View role="radiogroup" accessibilityLabel="Moyen de paiement" style={styles.methods}>
                  {methods.map((m) => {
                    const checked = method === m.id;
                    return (
                      <Pressable
                        key={m.id}
                        accessibilityRole="radio"
                        accessibilityLabel={m.label}
                        accessibilityState={{ checked }}
                        onPress={() => {
                          setMethod(m.id);
                          setNotice(undefined);
                        }}
                        style={(state) => [
                          styles.method,
                          // `hovered` only exists on web.
                          (state as { hovered?: boolean }).hovered === true && styles.methodHovered,
                          checked && styles.methodChecked,
                        ]}
                      >
                        <View style={styles.check}>{checked && <View style={styles.checkMark} />}</View>
                        <View style={styles.methodText}>
                          <Text style={styles.methodLabel}>{m.label}</Text>
                          <Text style={styles.small}>{m.detail}</Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>

                <Button
                  label={method === null ? 'Choisissez un moyen de paiement' : `Payer ${cart.total} €`}
                  onPress={pay}
                  disabled={method === null}
                />
                <Button label="Retour au panier" variant="secondary" onPress={cart.open} />
                {notice !== undefined && (
                  <Text role="alert" style={styles.notice}>
                    {notice}
                  </Text>
                )}
                <Text style={styles.onPrimary}>Paiement sécurisé. Vos cartes sont actives dès que le paiement est validé.</Text>
              </View>

              <View style={styles.desk}>
                <Text style={styles.deskTitle}>Vous préférez payer à l'accueil ?</Text>
                <Text style={styles.small}>Tout se fait sur place : l'accueil met en place la formule de votre choix.</Text>
              </View>
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function Fact({ title, text }: { title: string; text: string }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factTitle}>{title}</Text>
      <Text style={styles.small}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  scroll: {
    flex: 1,
  },
  page: {
    width: '100%',
    maxWidth: MAX_WIDTH,
    alignSelf: 'center',
    paddingHorizontal: space.xl,
  },
  content: {
    gap: space.xl,
    paddingTop: space.l,
    paddingBottom: space.huge,
  },
  steps: {
    flexDirection: 'row',
    gap: space.s,
  },
  step: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    paddingBottom: space.s,
    borderBottomWidth: 3,
    borderBottomColor: colors.border,
  },
  stepReached: {
    borderBottomColor: colors.primary,
  },
  stepNumber: {
    width: 24,
    height: 24,
    lineHeight: 24,
    textAlign: 'center',
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.primary,
    backgroundColor: colors.surfaceAlt,
  },
  stepNumberCurrent: {
    backgroundColor: colors.accent,
  },
  stepLabel: {
    flexShrink: 1,
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.muted,
  },
  stepLabelCurrent: {
    fontFamily: fonts.extrabold,
    color: colors.primary,
  },
  heading: {
    gap: space.m,
  },
  empty: {
    gap: space.m,
    padding: space.xxl,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  emptyTitle: {
    fontFamily: fonts.bold,
    fontSize: 19,
    color: colors.text,
  },
  emptyButton: {
    width: 280,
    maxWidth: '100%',
  },
  layout: {
    gap: space.xl,
  },
  layoutWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  column: {
    gap: space.xl,
  },
  main: {
    flex: 1.4,
  },
  aside: {
    flex: 1,
  },
  box: {
    gap: space.m,
    padding: space.xl,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  boxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.m,
  },
  boxTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 15,
    letterSpacing: 0.75,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingTop: space.m,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  lineText: {
    flex: 1,
    gap: 2,
  },
  activity: {
    fontFamily: fonts.extrabold,
    fontSize: 18,
    color: colors.primary,
  },
  name: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.text,
  },
  linePrice: {
    fontFamily: fonts.extrabold,
    fontSize: 22,
    color: colors.primary,
  },
  subtotal: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: space.m,
    borderTopWidth: sizes.border,
    borderTopColor: colors.primary,
  },
  subtotalLabel: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.text,
  },
  subtotalPrice: {
    fontFamily: fonts.extrabold,
    fontSize: 22,
    color: colors.primary,
  },
  holder: {
    gap: 2,
  },
  facts: {
    gap: space.m,
  },
  fact: {
    gap: space.xs,
    padding: space.l,
    backgroundColor: colors.surfaceAlt,
  },
  factTitle: {
    fontFamily: fonts.bold,
    fontSize: 15,
    color: colors.primary,
  },
  payment: {
    gap: space.l,
    padding: space.xl,
    backgroundColor: colors.primary,
  },
  paymentTitle: {
    color: colors.surface,
  },
  total: {
    gap: space.xs,
  },
  totalLabel: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.surface,
  },
  totalPrice: {
    fontFamily: fonts.extrabold,
    fontSize: 44,
    lineHeight: 48,
    color: colors.accent,
  },
  methods: {
    gap: space.s,
  },
  method: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    borderWidth: sizes.border,
    borderColor: colors.surface,
    backgroundColor: colors.surface,
  },
  methodHovered: {
    backgroundColor: colors.surfaceAlt,
  },
  methodChecked: {
    borderColor: colors.accent,
    backgroundColor: colors.surfaceAlt,
  },
  check: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  checkMark: {
    width: 11,
    height: 11,
    backgroundColor: colors.primary,
  },
  methodText: {
    flex: 1,
    gap: 2,
  },
  methodLabel: {
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.text,
  },
  notice: {
    padding: space.m,
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
    backgroundColor: colors.surface,
  },
  desk: {
    gap: space.xs,
    padding: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  deskTitle: {
    fontFamily: fonts.bold,
    fontSize: 15,
    color: colors.text,
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 21,
    color: colors.muted,
  },
  onPrimary: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 21,
    color: colors.surface,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.error,
  },
});
