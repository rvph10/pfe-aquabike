import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, ApiError } from '../api/client';
import { CartLine, useCart } from '../cart/CartProvider';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { StripeForm } from '../components/StripeForm';
import { colors, fonts, radius, space } from '../theme';
import { formatPrice } from '../utils/prices';

const MAX_QUANTITE = 10;

type Achat = { reference: string; clientSecret: string };

type Me = { email: string | null; nom: string | null; prenom: string | null };

// The phone version of the order: the cart itself, quantities changed in place, then Stripe's payment sheet.
export default function Payment() {
  const router = useRouter();
  const cart = useCart();
  const { bottom } = useSafeAreaInsets();
  const [me, setMe] = useState<Me>();
  const [achat, setAchat] = useState<Achat>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  // An order is made for one cart: once the cart changes, the client pays a new one.
  useEffect(() => setAchat(undefined), [cart.lines]);

  useEffect(() => {
    api<Me>('/me').then(setMe, () => undefined);
  }, []);

  // Creates the order; Stripe's sheet then opens by itself.
  async function pay() {
    setBusy(true);
    setError(undefined);
    try {
      const formuleIds = cart.lines.flatMap((line) => Array<number>(line.quantite).fill(line.formuleId));
      setAchat(await api<Achat>('/achats', { method: 'POST', body: { formuleIds, mobile: true } }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  if (cart.lines.length === 0) {
    return (
      <ScrollView style={styles.root} contentContainerStyle={styles.page} contentInsetAdjustmentBehavior="automatic">
        <EmptyState picture="cart" title="Votre panier est vide" text="Ajoutez une formule depuis l'onglet Tarifs.">
          <Button label="Voir les tarifs" onPress={() => router.navigate('/')} />
        </EmptyState>
      </ScrollView>
    );
  }

  const holder = me === undefined ? undefined : [me.prenom, me.nom].filter(Boolean).join(' ');

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.page} contentInsetAdjustmentBehavior="automatic">
        <View style={styles.section}>
          <Text role="heading" style={styles.sectionTitle}>
            Vos formules
          </Text>
          <View style={styles.group}>
            {cart.lines.map((line) => (
              <Line key={line.formuleId} line={line} />
            ))}
            <View style={styles.total}>
              <Text style={styles.totalLabel}>Total</Text>
              <Text style={styles.totalPrice}>{formatPrice(cart.total)}</Text>
            </View>
          </View>
          <Text style={styles.footer}>Chaque carte s'utilise pour son activité et démarre à votre première réservation.</Text>
        </View>

        {holder !== undefined && (
          <View style={styles.section}>
            <Text role="heading" style={styles.sectionTitle}>
              Au nom de
            </Text>
            <View style={[styles.group, styles.holder]}>
              <Text style={styles.name}>{holder}</Text>
              {me?.email !== null && <Text style={styles.detail}>{me?.email}</Text>}
            </View>
          </View>
        )}

        <Text style={styles.footer}>
          Paiement sécurisé par Stripe : Bancontact, carte ou un autre moyen proposé. Vous préférez payer sur place ? L'accueil s'en charge.
        </Text>
        {error !== undefined && (
          <Text role="alert" style={styles.error}>
            {error}
          </Text>
        )}
      </ScrollView>

      <View style={[styles.bar, { paddingBottom: space.l + bottom }]}>
        {achat === undefined ? (
          <Button label={`Payer ${formatPrice(cart.total)}`} onPress={pay} loading={busy} />
        ) : (
          <StripeForm clientSecret={achat.clientSecret} reference={achat.reference} total={cart.total} />
        )}
      </View>
    </View>
  );
}

// One pass of the cart: minus at one removes it.
function Line({ line }: { line: CartLine }) {
  const cart = useCart();
  const label = `${line.activite} ${line.nom}`;
  return (
    <View style={styles.line}>
      <View style={styles.lineText}>
        <Text style={styles.name}>{line.nom}</Text>
        <Text style={styles.detail}>
          {line.activite} · {formatPrice(line.prix * line.quantite)}
        </Text>
      </View>
      <View style={styles.stepper}>
        <Step
          label={line.quantite === 1 ? `Retirer ${label}` : `Une ${label} de moins`}
          sign="−"
          onPress={() => cart.setQuantite(line.formuleId, line.quantite - 1)}
        />
        <Text style={styles.quantity} accessibilityLabel={`Quantité ${line.quantite}`}>
          {line.quantite}
        </Text>
        <Step
          label={`Une ${label} de plus`}
          sign="+"
          disabled={line.quantite >= MAX_QUANTITE}
          onPress={() => cart.setQuantite(line.formuleId, line.quantite + 1)}
        />
      </View>
    </View>
  );
}

function Step({ label, sign, disabled = false, onPress }: { label: string; sign: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.step, pressed && styles.stepPressed, disabled && styles.stepDisabled]}
    >
      <Text style={styles.stepSign}>{sign}</Text>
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
  line: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.m,
    paddingHorizontal: space.l,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  lineText: {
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
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.m,
    backgroundColor: colors.surfaceAlt,
  },
  step: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.m,
  },
  stepPressed: {
    backgroundColor: colors.border,
  },
  stepDisabled: {
    opacity: 0.4,
  },
  stepSign: {
    fontFamily: fonts.semibold,
    fontSize: 22,
    color: colors.primary,
  },
  quantity: {
    minWidth: 24,
    textAlign: 'center',
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.text,
  },
  total: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: space.m,
    paddingHorizontal: space.l,
  },
  totalLabel: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.text,
  },
  totalPrice: {
    fontFamily: fonts.extrabold,
    fontSize: 22,
    color: colors.primary,
  },
  holder: {
    gap: 2,
    paddingVertical: space.m,
    paddingHorizontal: space.l,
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
});
