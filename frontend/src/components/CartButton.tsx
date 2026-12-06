import Ionicons from '@expo/vector-icons/Ionicons';
import { usePathname } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isStaffOnly, useAuth } from '../auth/AuthProvider';
import { useCart } from '../cart/CartProvider';
import { colors, fonts, space } from '../theme';

const SIZE = space.huge;
const BADGE = 24;
// In the app these screens sit above the iOS tab bar, 49 pt above the home indicator area: the button moves up above it.
const TAB_SCREENS = ['/', '/planning', '/mes-reservations', '/mes-cartes', '/compte', '/profil'];
const TAB_BAR = 49;

function useVisible() {
  const { count, isOpen } = useCart();
  const { status, roles } = useAuth();
  const pathname = usePathname();
  // Same rule as the header: front desk accounts sell from the Vente screen.
  const staffOnly = status === 'signedIn' && isStaffOnly(roles);
  // A session's own action bar is at the bottom, where the button would cover it; its header stays on screen.
  return !staffOnly && count > 0 && !isOpen && pathname !== '/paiement' && !pathname.startsWith('/seance/');
}

// The header scrolls away with the page: this button keeps the cart one tap away.
// Round on purpose: an exception to the no-rounded-corners rule, for this floating button only.
export function CartButton() {
  const { count, open } = useCart();
  const { bottom } = useSafeAreaInsets();
  const pathname = usePathname();
  const above = Platform.OS !== 'web' && TAB_SCREENS.includes(pathname) ? TAB_BAR : 0;

  if (!useVisible()) return null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Panier, ${count} ${count === 1 ? 'formule' : 'formules'}`}
      onPress={open}
      style={({ pressed }) => [styles.button, { bottom: bottom + above + space.l }, pressed && styles.pressed]}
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

// Last child of a scrolling page: the end of the page can scroll up above the button instead of staying under it.
export function CartButtonSpacer() {
  const { bottom } = useSafeAreaInsets();
  if (!useVisible()) return null;
  return <View style={{ height: SIZE + space.l * 2 + bottom }} />;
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
