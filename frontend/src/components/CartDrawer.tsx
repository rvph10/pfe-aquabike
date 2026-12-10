import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isStaffOnly, useAuth } from '../auth/AuthProvider';
import { CartLine, useCart } from '../cart/CartProvider';
import { colors, fonts, sizes, space, textSize } from '../theme';
import { Button } from './Button';
import { LinkButton } from './LinkButton';
import { Tag } from './Tag';
import { formatPrice } from '../utils/prices';

const MAX_WIDTH = 440;
const MAX_QUANTITE = 10;
const DURATION = 220;
// The native driver animates on the UI thread; it does not exist on the web.
const useNativeDriver = Platform.OS !== 'web';

// The cart slides in from the right. A tap on the dimmed page, Escape, the close button
// or a swipe to the right closes it.
export function CartDrawer() {
  const cart = useCart();
  const { width } = useWindowDimensions();
  const panelWidth = Math.min(MAX_WIDTH, width);
  const { top, bottom } = useSafeAreaInsets();
  const offset = useRef(new Animated.Value(panelWidth)).current;
  // Stays true while the closing animation runs, so the panel slides out before the Modal goes.
  const [mounted, setMounted] = useState(cart.isOpen);

  useEffect(() => {
    if (cart.isOpen) {
      setMounted(true);
      Animated.timing(offset, { toValue: 0, duration: DURATION, useNativeDriver }).start();
    } else {
      Animated.timing(offset, { toValue: panelWidth, duration: DURATION, useNativeDriver })
        // An animation stopped by a new one (the cart reopened) must not hide the panel.
        .start(({ finished }) => finished && setMounted(false));
    }
  }, [cart.isOpen, offset, panelWidth]);

  const { close } = cart;
  const swipe = useMemo(
    () =>
      PanResponder.create({
      // Only a clearly horizontal drag to the right: vertical drags keep scrolling the list.
      onMoveShouldSetPanResponder: (_, g) => g.dx > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderMove: (_, g) => offset.setValue(Math.max(0, g.dx)),
      onPanResponderRelease: (_, g) => {
        if (g.dx > panelWidth / 3 || g.vx > 0.5) close();
        else Animated.spring(offset, { toValue: 0, useNativeDriver }).start();
      },
    }),
    [offset, panelWidth, close],
  );

  const backdrop = offset.interpolate({ inputRange: [0, panelWidth], outputRange: [0.45, 0], extrapolate: 'clamp' });

  return (
    <Modal transparent visible={mounted} animationType="none" onRequestClose={cart.close}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdrop }]}>
        <Pressable accessibilityLabel="Fermer le panier" style={StyleSheet.absoluteFill} onPress={cart.close} />
      </Animated.View>
      <Animated.View
        {...swipe.panHandlers}
        role="dialog"
        aria-modal
        accessibilityLabel="Mon panier"
        style={[styles.panel, { width: panelWidth, paddingTop: top, paddingBottom: bottom, transform: [{ translateX: offset }] }]}
      >
        <Panel />
      </Animated.View>
    </Modal>
  );
}

function Panel() {
  const router = useRouter();
  const { status, roles } = useAuth();
  const cart = useCart();
  const staffOnly = status === 'signedIn' && isStaffOnly(roles);
  // `navigate` does not stack a second recap when the cart is opened from the recap itself.
  const goTo = (path: '/paiement' | '/login' | '/accueil/vente') => {
    cart.close();
    router.navigate(path);
  };

  return (
    <>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Tag label="Aqualine · Vos formules" tone="plain" />
          <Text role="heading" style={styles.title}>
            Mon panier
          </Text>
          <Text style={styles.subtitle}>
            {cart.count === 0 ? 'Aucune formule' : cart.count === 1 ? '1 formule sélectionnée' : `${cart.count} formules sélectionnées`}
          </Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Fermer le panier" onPress={cart.close} style={styles.close}>
          <Text style={styles.closeLabel}>×</Text>
        </Pressable>
      </View>

      {cart.lines.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>Votre panier est vide</Text>
          <Text style={styles.small}>Choisissez une formule dans les tarifs, puis ajoutez-la au panier.</Text>
          <LinkButton label="Voir les formules" onPress={cart.close} />
        </View>
      ) : (
        <>
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {cart.lines.map((line) => (
              <Line key={line.formuleId} line={line} />
            ))}
          </ScrollView>

          <View style={styles.footer}>
            <View style={styles.total}>
              <Text style={styles.totalLabel}>Total</Text>
              <Text style={styles.totalPrice}>{formatPrice(cart.total)}</Text>
            </View>
            {staffOnly ? (
              <>
                <Text style={styles.small}>Ce compte est celui de l'accueil : vendez les formules depuis l'écran Vente.</Text>
                <Button label="Aller à la vente" onPress={() => goTo('/accueil/vente')} />
              </>
            ) : status === 'signedIn' ? (
              <Button label="Valider mon panier" onPress={() => goTo('/paiement')} />
            ) : (
              <Button label="Se connecter pour valider" onPress={() => goTo('/login')} />
            )}
            <Text style={styles.small}>Vous préférez payer à l'accueil ? Tout se fait sur place.</Text>
            <LinkButton label="Ajouter d'autres formules" onPress={cart.close} />
          </View>
        </>
      )}
    </>
  );
}

function Line({ line }: { line: CartLine }) {
  const cart = useCart();
  const label = `${line.activite} ${line.nom}`;

  return (
    <View style={styles.line}>
      <View style={styles.lineTop}>
        <View style={styles.lineText}>
          <Text style={styles.activity}>{line.activite}</Text>
          <Text style={styles.name}>{line.nom}</Text>
        </View>
        <LinkButton label="Retirer" onPress={() => cart.remove(line.formuleId)} />
      </View>
      <View style={styles.lineBottom}>
        <View style={styles.stepper}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Une ${label} de moins`}
            onPress={() => cart.setQuantite(line.formuleId, line.quantite - 1)}
            style={styles.step}
          >
            <Text style={styles.stepLabel}>−</Text>
          </Pressable>
          <Text style={styles.quantity} accessibilityLabel={`Quantité ${line.quantite}`}>
            {line.quantite}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Une ${label} de plus`}
            aria-disabled={line.quantite >= MAX_QUANTITE}
            disabled={line.quantite >= MAX_QUANTITE}
            onPress={() => cart.setQuantite(line.formuleId, line.quantite + 1)}
            style={[styles.step, line.quantite >= MAX_QUANTITE && styles.disabled]}
          >
            <Text style={styles.stepLabel}>+</Text>
          </Pressable>
        </View>
        <View style={styles.prices}>
          <Text style={styles.price}>{formatPrice(line.prix * line.quantite)}</Text>
          {line.quantite > 1 && <Text style={styles.unit}>{formatPrice(line.prix)} / formule</Text>}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    backgroundColor: colors.primaryDark,
  },
  panel: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.m,
    padding: space.xl,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerText: {
    flex: 1,
    alignItems: 'flex-start',
    gap: space.s,
  },
  title: {
    fontFamily: fonts.extrabold,
    fontSize: 30,
    lineHeight: 32,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  subtitle: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  close: {
    width: sizes.touch,
    height: sizes.touch,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  closeLabel: {
    fontFamily: fonts.semibold,
    fontSize: 24,
    lineHeight: 28,
    color: colors.primary,
  },
  empty: {
    gap: space.s,
    padding: space.xl,
  },
  emptyTitle: {
    fontFamily: fonts.bold,
    fontSize: 17,
    color: colors.text,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: space.xl,
  },
  line: {
    gap: space.s,
    paddingVertical: space.l,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  lineTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.m,
  },
  lineText: {
    flex: 1,
  },
  activity: {
    fontFamily: fonts.extrabold,
    fontSize: 19,
    color: colors.primary,
  },
  name: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.text,
  },
  lineBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.m,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  step: {
    width: sizes.touch,
    height: sizes.touch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepLabel: {
    fontFamily: fonts.semibold,
    fontSize: 20,
    color: colors.primary,
  },
  disabled: {
    opacity: 0.4,
  },
  quantity: {
    minWidth: 28,
    textAlign: 'center',
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.text,
  },
  prices: {
    alignItems: 'flex-end',
  },
  price: {
    fontFamily: fonts.extrabold,
    fontSize: 22,
    color: colors.primary,
  },
  unit: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.muted,
  },
  footer: {
    gap: space.m,
    padding: space.xl,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surfaceAlt,
  },
  total: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  totalLabel: {
    fontFamily: fonts.bold,
    fontSize: 17,
    color: colors.text,
  },
  totalPrice: {
    fontFamily: fonts.extrabold,
    fontSize: 32,
    color: colors.primary,
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    lineHeight: 20,
    color: colors.muted,
  },
});
