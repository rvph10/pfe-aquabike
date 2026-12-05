import Ionicons from '@expo/vector-icons/Ionicons';
import { usePathname } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isStaff, useAuth } from '../auth/AuthProvider';
import { useCart } from '../cart/CartProvider';
import { colors, fonts, space } from '../theme';

const SIZE = space.huge;
const BADGE = 24;

// The header scrolls away with the page: this button keeps the cart one tap away.
// Round on purpose: an exception to the no-rounded-corners rule, for this floating button only.
export function CartButton() {
  const { count, isOpen, open } = useCart();
  const { status, roles } = useAuth();
  const pathname = usePathname();
  const { bottom } = useSafeAreaInsets();

  // Same rule as the header: front desk accounts sell from the Vente screen.
  const staffOnly = status === 'signedIn' && isStaff(roles) && !roles.includes('client');
  if (staffOnly || count === 0 || isOpen || pathname === '/paiement') return null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Panier, ${count} ${count === 1 ? 'formule' : 'formules'}`}
      onPress={open}
      style={({ pressed }) => [styles.button, { bottom: bottom + space.l }, pressed && styles.pressed]}
    >
      {({ pressed }) => (
        <>
          <Ionicons name="cart" size={26} color={pressed ? colors.accent : colors.primary} />
          <Text style={styles.badge}>{count}</Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    position: 'absolute',
    right: space.l,
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: colors.primary,
    backgroundColor: colors.accent,
  },
  pressed: {
    backgroundColor: colors.primary,
  },
  badge: {
    position: 'absolute',
    top: -space.xs,
    right: -space.xs,
    minWidth: BADGE,
    height: BADGE,
    borderRadius: BADGE / 2,
    paddingHorizontal: space.xs,
    // White ring keeps the badge apart from the button's teal border.
    borderWidth: 2,
    borderColor: colors.surface,
    backgroundColor: colors.primary,
    color: colors.accent,
    fontFamily: fonts.bold,
    fontSize: 12,
    lineHeight: BADGE - 4,
    textAlign: 'center',
    overflow: 'hidden',
  },
});
