import { Stack, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../../api/client';
import { useCart } from '../../../cart/CartProvider';
import { Button } from '../../../components/Button';
import { EmptyState } from '../../../components/EmptyState';
import { isActive } from '../../../components/isActive';
import { ActiviteFormules, Formule } from '../../../data/formules';
import { colors, fonts, radius, space } from '../../../theme';
import { formatPrice } from '../../../utils/prices';

// "5 semaines", "3 mois", "un an": how long the client has to use the sessions.
function formatDuration(weeks: number): string {
  if (weeks <= 8) return `${weeks} ${weeks === 1 ? 'semaine' : 'semaines'}`;
  const months = Math.round(weeks / 4.345);
  return months === 12 ? 'un an' : `${months} mois`;
}

// A pass read as a habit rather than by its name: how often it lets the client come, and for how long.
function rhythm(formule: Formule): { headline: string; detail: string } {
  const duration = formatDuration(formule.validiteSemaines);
  if (formule.nbSeances === null) return { headline: 'Autant que vous voulez', detail: `Séances illimitées pendant ${duration}` };
  if (formule.nbSeances === 1) return { headline: 'Une séance, pour essayer', detail: `À utiliser dans les ${duration}` };
  // Rounded down, so the headline never promises more sessions than the pass holds.
  const perWeek = formule.nbSeances / formule.validiteSemaines;
  const often =
    perWeek >= 0.9
      ? `${Math.max(1, Math.floor(perWeek + 0.1))} fois par semaine`
      : `${Math.max(1, Math.floor((perWeek * 52) / 12))} fois par mois`;
  return {
    headline: `${often}, pendant ${duration}`,
    detail: `${formule.nbSeances} séances · ${formatPrice(formule.prix / formule.nbSeances)} la séance`,
  };
}

// The pass with sessions that costs least per session: the one worth pointing out.
function cheapestId(formules: Formule[]): number | undefined {
  const counted = formules.filter((formule) => formule.nbSeances !== null && formule.nbSeances > 1);
  return counted.sort((a, b) => a.prix / a.nbSeances! - b.prix / b.nbSeances!)[0]?.id;
}

// The phone version of the prices: one activity at a time, each pass told as a rhythm, so the client picks how often
// they want to come rather than comparing names and prices.
export default function Prices() {
  const router = useRouter();
  const cart = useCart();
  const [activities, setActivities] = useState<ActiviteFormules[]>();
  const [selected, setSelected] = useState<number>();
  const [loadError, setLoadError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError(undefined);
    api<ActiviteFormules[]>('/formules', { signal: controller.signal }).then(setActivities, (failure: ApiError) => {
      if (!controller.signal.aborted) setLoadError(failure.message);
    });
    return () => controller.abort();
  }, [attempt]);

  const activity = activities?.find((item) => item.id === selected) ?? activities?.[0];
  const best = activity === undefined ? undefined : cheapestId(activity.formules);

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.page} contentInsetAdjustmentBehavior="automatic">
      <Stack.Screen options={{ headerStyle: { backgroundColor: colors.surfaceAlt } }} />
      {activities === undefined ? (
        loadError === undefined ? (
          <ActivityIndicator color={colors.primary} style={styles.loading} />
        ) : (
          <EmptyState picture="offline" title="Tarifs indisponibles" text={loadError}>
            <Button label="Réessayer" variant="secondary" onPress={() => setAttempt((count) => count + 1)} />
          </EmptyState>
        )
      ) : activity === undefined ? (
        <EmptyState picture="cart" title="Aucune formule en vente" text="Renseignez-vous à l'accueil au 02 355 33 24." />
      ) : (
        <>
          {cart.count > 0 && (
            <View style={styles.summary}>
              <View style={styles.summaryText}>
                <Text style={styles.summaryCount}>{cart.count === 1 ? '1 formule choisie' : `${cart.count} formules choisies`}</Text>
                <Text style={styles.summaryTotal}>{formatPrice(cart.total)}</Text>
              </View>
              <View style={styles.summaryButton}>
                <Button label="Commander" onPress={() => router.push('/paiement')} />
              </View>
            </View>
          )}

          <View role="tablist" style={styles.segments}>
            {activities.map((item) => {
              const current = item.id === activity.id;
              return (
                <Pressable
                  key={item.id}
                  role="tab"
                  aria-selected={current}
                  onPress={() => setSelected(item.id)}
                  style={(state) => [styles.segment, current ? styles.segmentSelected : isActive(state) && styles.segmentActive]}
                >
                  <Text style={[styles.segmentLabel, current && styles.segmentLabelSelected]} numberOfLines={2}>
                    {item.nom}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.heading}>
            <Text role="heading" style={styles.title}>
              À quel rythme voulez-vous venir ?
            </Text>
            {activity.description !== null && <Text style={styles.intro}>{activity.description}</Text>}
          </View>

          {activity.formules.map((formule) => {
            const quantity = cart.lines.find((line) => line.formuleId === formule.id)?.quantite ?? 0;
            const { headline, detail } = rhythm(formule);
            return (
              <View key={formule.id} style={[styles.pass, formule.id === best && styles.passBest]}>
                {formule.id === best && <Text style={styles.best}>Meilleur prix par séance</Text>}
                <View style={styles.passTop}>
                  <View style={styles.passText}>
                    <Text style={styles.headline}>{headline}</Text>
                    <Text style={styles.detail}>{detail}</Text>
                  </View>
                  <Text style={styles.price}>{formatPrice(formule.prix)}</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Choisir ${activity.nom}, ${formule.nom}, ${formatPrice(formule.prix)}${quantity > 0 ? `, ${quantity} déjà choisie` : ''}`}
                  onPress={() => cart.add({ formuleId: formule.id, activite: activity.nom, nom: formule.nom, prix: formule.prix })}
                  style={({ pressed }) => [styles.add, quantity > 0 && styles.added, pressed && styles.addPressed]}
                >
                  <Text style={[styles.addLabel, quantity > 0 && styles.addedLabel]}>
                    {quantity === 0
                      ? 'Choisir cette formule'
                      : quantity === 1
                        ? 'Choisie · en ajouter une'
                        : `${quantity} choisies · en ajouter une`}
                  </Text>
                </Pressable>
              </View>
            );
          })}

          <Text style={styles.footer}>
            Chaque cours dure 45 minutes. La durée de votre carte commence à votre première réservation, pas à l'achat. Vous préférez payer
            sur place ? L'accueil s'en charge.
          </Text>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surfaceAlt,
  },
  page: {
    gap: space.l,
    padding: space.l,
    paddingBottom: space.xxl,
  },
  loading: {
    paddingVertical: space.xxl,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.l,
    padding: space.l,
    borderRadius: radius.l,
    backgroundColor: colors.surface,
  },
  summaryText: {
    flex: 1,
  },
  summaryCount: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  summaryTotal: {
    fontFamily: fonts.extrabold,
    fontSize: 22,
    color: colors.primary,
  },
  summaryButton: {
    flex: 1.2,
  },
  // The iOS segmented control: a grey track, the chosen activity raised in white.
  segments: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: radius.m,
    backgroundColor: colors.border,
  },
  segment: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.xs,
    borderRadius: radius.s,
  },
  segmentSelected: {
    backgroundColor: colors.surface,
  },
  segmentActive: {
    opacity: 0.6,
  },
  segmentLabel: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    textAlign: 'center',
    color: colors.text,
  },
  segmentLabelSelected: {
    color: colors.primary,
  },
  heading: {
    gap: space.xs,
    paddingHorizontal: space.xs,
    paddingTop: space.s,
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 20,
    color: colors.text,
  },
  intro: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 22,
    color: colors.muted,
  },
  pass: {
    gap: space.m,
    padding: space.l,
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: radius.l,
    backgroundColor: colors.surface,
  },
  passBest: {
    borderColor: colors.primary,
  },
  best: {
    alignSelf: 'flex-start',
    paddingHorizontal: space.s,
    paddingVertical: 2,
    borderRadius: radius.s,
    overflow: 'hidden',
    backgroundColor: colors.accent,
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.primary,
  },
  passTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.m,
  },
  passText: {
    flex: 1,
    gap: 2,
  },
  headline: {
    fontFamily: fonts.bold,
    fontSize: 17,
    lineHeight: 23,
    color: colors.text,
  },
  detail: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  price: {
    fontFamily: fonts.extrabold,
    fontSize: 22,
    color: colors.primary,
  },
  add: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.m,
    backgroundColor: colors.surfaceAlt,
  },
  added: {
    backgroundColor: colors.primary,
  },
  addPressed: {
    opacity: 0.7,
  },
  addLabel: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.primary,
  },
  addedLabel: {
    color: colors.surface,
  },
  footer: {
    paddingHorizontal: space.xs,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 20,
    color: colors.muted,
  },
});
