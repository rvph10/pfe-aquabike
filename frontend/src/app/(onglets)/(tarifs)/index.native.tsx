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
import { formatPassDetail, formatPrice } from '../../../utils/prices';

// The phone version of the prices: each activity's passes in a group, a tap puts one in the cart.
// The cart is the order page, reached from the header or the summary at the top; iOS lays its tab bar over the
// bottom of the page, so nothing is pinned there.
export default function Prices() {
  const router = useRouter();
  const cart = useCart();
  const [activities, setActivities] = useState<ActiviteFormules[]>();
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

  return (
    <View style={styles.root}>
      <Stack.Screen
        options={{
          headerStyle: { backgroundColor: colors.surfaceAlt },
          headerRight: () =>
            cart.count > 0 && (
              <Pressable accessibilityRole="button" hitSlop={space.m} onPress={() => router.push('/paiement')}>
                <Text style={styles.headerButton}>Panier ({cart.count})</Text>
              </Pressable>
            ),
        }}
      />
      <ScrollView contentContainerStyle={styles.page} contentInsetAdjustmentBehavior="automatic">
        {cart.count > 0 && (
          <View style={styles.summary}>
            <View style={styles.summaryText}>
              <Text style={styles.summaryCount}>
                {cart.count === 1 ? '1 formule dans le panier' : `${cart.count} formules dans le panier`}
              </Text>
              <Text style={styles.summaryTotal}>{formatPrice(cart.total)}</Text>
            </View>
            <View style={styles.summaryButton}>
              <Button label="Commander" onPress={() => router.push('/paiement')} />
            </View>
          </View>
        )}
        {activities === undefined ? (
          loadError === undefined ? (
            <ActivityIndicator color={colors.primary} style={styles.loading} />
          ) : (
            <EmptyState picture="offline" title="Tarifs indisponibles" text={loadError}>
              <Button label="Réessayer" variant="secondary" onPress={() => setAttempt((count) => count + 1)} />
            </EmptyState>
          )
        ) : activities.length === 0 ? (
          <EmptyState picture="cart" title="Aucune formule en vente" text="Renseignez-vous à l'accueil au 02 355 33 24." />
        ) : (
          <>
            <Text style={styles.intro}>Chaque cours dure 45 minutes. Votre carte démarre à votre première réservation, pas à l'achat.</Text>
            {activities.map((activity) => (
              <View key={activity.id} style={styles.section}>
                <Text role="heading" style={styles.sectionTitle}>
                  {activity.nom}
                </Text>
                <View style={styles.group}>
                  {activity.formules.map((formule, index) => (
                    <PassRow
                      key={formule.id}
                      formule={formule}
                      last={index === activity.formules.length - 1}
                      quantity={cart.lines.find((line) => line.formuleId === formule.id)?.quantite ?? 0}
                      onAdd={() => cart.add({ formuleId: formule.id, activite: activity.nom, nom: formule.nom, prix: formule.prix })}
                    />
                  ))}
                </View>
                {activity.description !== null && <Text style={styles.footer}>{activity.description}</Text>}
              </View>
            ))}
            <Text style={styles.footer}>Vous préférez payer sur place ? L'accueil met en place la formule de votre choix.</Text>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function PassRow({ formule, last, quantity, onAdd }: { formule: Formule; last: boolean; quantity: number; onAdd: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Ajouter ${formule.nom} au panier, ${formatPrice(formule.prix)}${quantity > 0 ? `, ${quantity} dans le panier` : ''}`}
      onPress={onAdd}
      style={(state) => [styles.row, !last && styles.separator, isActive(state) && styles.rowActive]}
    >
      <View style={styles.rowText}>
        <Text style={styles.name}>{formule.nom}</Text>
        <Text style={styles.detail}>{formatPassDetail(formule)}</Text>
      </View>
      <Text style={styles.price}>{formatPrice(formule.prix)}</Text>
      <View style={[styles.add, quantity > 0 && styles.added]}>
        <Text style={[styles.addLabel, quantity > 0 && styles.addedLabel]}>{quantity > 0 ? `${quantity} ✓` : 'Ajouter'}</Text>
      </View>
    </Pressable>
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
    minHeight: 64,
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
  name: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.text,
  },
  detail: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  price: {
    fontFamily: fonts.bold,
    fontSize: 17,
    color: colors.text,
  },
  add: {
    minWidth: 76,
    alignItems: 'center',
    paddingHorizontal: space.m,
    paddingVertical: space.s,
    borderRadius: radius.l,
    backgroundColor: colors.surfaceAlt,
  },
  added: {
    backgroundColor: colors.primary,
  },
  addLabel: {
    fontFamily: fonts.semibold,
    fontSize: 14,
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
  headerButton: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.primary,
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
});
