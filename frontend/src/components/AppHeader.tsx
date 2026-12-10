import { usePathname, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { HostInstance, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSeanceAlerts } from '../alerts/SeanceAlerts';
import { isStaff, isStaffOnly, useAuth } from '../auth/AuthProvider';
import { useCart } from '../cart/CartProvider';
import { colors, fonts, sizes, space, textSize } from '../theme';
import { Button } from './Button';
import { Logo } from './Logo';

const WIDE = 900;

// CSS transitions only exist on the web; React Native's style types do not know them.
const transition = (Platform.OS === 'web' ? { transitionProperty: 'transform', transitionDuration: '180ms' } : {}) as ViewStyle;
const MAX_WIDTH = 1200;

const publicTabs = [
  { label: 'Planning', href: '/planning' },
  { label: 'Tarifs', href: '/' },
] as const;

const clientTabs = [
  { label: 'Planning', href: '/planning' },
  { label: 'Mes réservations', href: '/mes-reservations' },
  { label: 'Mes cartes', href: '/mes-cartes' },
  { label: 'Tarifs', href: '/' },
] as const;

// On phones the tabs go on a second line, one row that scrolls sideways when it does not fit.
export function AppHeader() {
  const router = useRouter();
  const pathname = usePathname();
  const { status, roles } = useAuth();
  const { width } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  const { offers, cancelled } = useSeanceAlerts();
  const alerts = offers + cancelled;
  const wide = width >= WIDE;
  const signedIn = status === 'signedIn';
  const tabs: readonly { label: string; href: string }[] = [
    ...(signedIn && roles.includes('client') ? clientTabs : publicTabs),
    ...(signedIn && isStaff(roles) ? [{ label: 'Espace accueil', href: '/accueil/aujourdhui' }] : []),
  ];

  const nav = (
    <View role="navigation" style={[styles.nav, !wide && styles.navNarrow]}>
      {tabs.map((tab) => {
        const active = pathname === tab.href;
        const badge = tab.href === '/mes-reservations' ? alerts : 0;
        return (
          <Pressable
            key={tab.href}
            accessibilityRole="link"
            accessibilityLabel={badge > 0 ? `${tab.label}, ${badge} à voir` : undefined}
            aria-selected={active}
            onPress={() => router.navigate(tab.href)}
            style={(state) => [styles.tab, active ? styles.tabActive : isHovered(state) && styles.tabHovered]}
          >
            {(state) => (
              <View style={styles.tabContent}>
                <Text style={[styles.tabLabel, !wide && styles.tabLabelNarrow, isHovered(state) && styles.tabLabelHovered, active && styles.tabLabelActive]}>
                  {tab.label}
                </Text>
                {/* Red while a place waits for an answer, as it expires; orange for cancellations only. */}
                {badge > 0 && <Text style={[styles.alertBadge, offers > 0 ? styles.alertUrgent : styles.alertNotice]}>{badge}</Text>}
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );

  // In the app the tab bar and the iOS header replace this one.
  if (Platform.OS !== 'web') return null;

  return (
    // On phones the header starts below the notch.
    <View style={[styles.header, wide ? styles.headerWide : styles.headerNarrow, { paddingTop: top + (wide ? space.l : space.s) }]}>
      <View style={[styles.inner, !wide && styles.innerNarrow]}>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Kineline"
          onPress={() => router.navigate('/')}
          style={(state) => [transition, isHovered(state) && styles.logoHovered]}
        >
          <Logo height={wide ? 32 : 24} />
        </Pressable>
        {wide && nav}
        <View style={[styles.actions, !wide && styles.actionsNarrow]}>
          {/* Front desk accounts sell from the Vente screen: online orders are for clients. */}
          {!(signedIn && isStaffOnly(roles)) && <CartButton />}
          {signedIn ? (
            <AccountMenu />
          ) : wide ? (
            <View style={styles.signIn}>
              <Button label="Se connecter" onPress={() => router.push('/login')} />
            </View>
          ) : (
            // A full button would push the logo off a narrow screen.
            <Pressable accessibilityRole="link" onPress={() => router.push('/login')} style={styles.accountButton}>
              {(state) => <Text style={[styles.accountLabel, isHovered(state) && styles.accountLabelHovered]}>Se connecter</Text>}
            </Pressable>
          )}
        </View>
      </View>
      {!wide && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.navRow}>
          {nav}
        </ScrollView>
      )}
    </View>
  );
}

function CartButton() {
  const { count, open } = useCart();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={count === 0 ? 'Panier, vide' : `Panier, ${count} ${count === 1 ? 'formule' : 'formules'}`}
      onPress={open}
      style={styles.cartButton}
    >
      {(state) => (
        <>
          <Text style={[styles.accountLabel, isHovered(state) && styles.accountLabelHovered]}>Panier</Text>
          {count > 0 && <Text style={styles.badge}>{count}</Text>}
        </>
      )}
    </Pressable>
  );
}

// The menu opens in a transparent Modal: it stays above the page, and a tap outside or Escape closes it.
function AccountMenu() {
  const router = useRouter();
  const { signOut, roles } = useAuth();
  const { width } = useWindowDimensions();
  const button = useRef<HostInstance>(null);
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);

  const open = () =>
    button.current?.measureInWindow((x, y, w, h) => setAnchor({ top: y + h + space.xs, right: width - (x + w) }));
  const close = () => setAnchor(null);
  const choose = (action: () => void) => () => {
    close();
    action();
  };

  return (
    <>
      <Pressable
        ref={button}
        accessibilityRole="button"
        accessibilityLabel="Mon compte"
        aria-expanded={anchor !== null}
        onPress={open}
        style={styles.accountButton}
      >
        {(state) => (
          <Text style={[styles.accountLabel, isHovered(state) && styles.accountLabelHovered]}>
            Mon compte {anchor === null ? '▾' : '▴'}
          </Text>
        )}
      </Pressable>

      <Modal transparent visible={anchor !== null} animationType="none" onRequestClose={close}>
        <Pressable accessibilityLabel="Fermer le menu" style={StyleSheet.absoluteFill} onPress={close} />
        {anchor !== null && (
          <View role="menu" style={[styles.menu, anchor]}>
            <MenuItem label="Mon profil" onPress={choose(() => router.navigate('/profil'))} />
            {/* An employee without a card has nothing to suspend. */}
            {!isStaffOnly(roles) && (
              <MenuItem label="Déclarer une maladie" onPress={choose(() => router.navigate('/declarer-maladie'))} />
            )}
            <MenuItem label="Se déconnecter" onPress={choose(signOut)} />
          </View>
        )}
      </Modal>
    </>
  );
}

// Hovered on a computer, pressed on a phone. `hovered` only exists on web.
function isHovered(state: { pressed: boolean; hovered?: boolean }): boolean {
  return state.pressed || state.hovered === true;
}

function MenuItem({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      role="menuitem"
      accessibilityLabel={label}
      onPress={onPress}
      style={(state) => [styles.item, isHovered(state) && styles.itemActive]}
    >
      <Text style={styles.itemLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingVertical: space.m,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  headerNarrow: {
    paddingBottom: 0,
  },
  headerWide: {
    paddingVertical: space.l,
  },
  inner: {
    width: '100%',
    maxWidth: MAX_WIDTH,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xxxl,
    paddingHorizontal: space.xl,
  },
  innerNarrow: {
    gap: space.m,
  },
  navRow: {
    paddingHorizontal: space.xl,
  },
  nav: {
    flexDirection: 'row',
    gap: space.xxl,
  },
  navNarrow: {
    gap: space.m,
  },
  tab: {
    minHeight: sizes.touch,
    justifyContent: 'center',
    paddingBottom: space.xs,
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
  },
  tabContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
  },
  tabActive: {
    borderBottomColor: colors.primary,
  },
  tabHovered: {
    borderBottomColor: colors.primarySoft,
  },
  tabLabel: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.muted,
  },
  // The four client tabs fit a 390 px phone, so none is out of sight.
  tabLabelNarrow: {
    fontSize: textSize.small,
  },
  tabLabelHovered: {
    color: colors.primary,
  },
  tabLabelActive: {
    fontFamily: fonts.extrabold,
    color: colors.primary,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xxl,
    marginLeft: 'auto',
  },
  actionsNarrow: {
    gap: space.m,
  },
  signIn: {
    width: 170,
  },
  cartButton: {
    minHeight: sizes.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
  },
  badge: {
    minWidth: 24,
    paddingHorizontal: space.xs,
    paddingVertical: 2,
    textAlign: 'center',
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.primary,
    backgroundColor: colors.accent,
  },
  alertBadge: {
    minWidth: 22,
    paddingHorizontal: space.xs,
    paddingVertical: 2,
    textAlign: 'center',
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.surface,
  },
  alertUrgent: {
    backgroundColor: colors.error,
  },
  alertNotice: {
    backgroundColor: colors.warning,
  },
  accountButton: {
    minHeight: sizes.touch,
    justifyContent: 'center',
  },
  accountLabel: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.primary,
  },
  accountLabelHovered: {
    textDecorationLine: 'underline',
  },
  logoHovered: {
    transform: [{ scale: 1.04 }],
  },
  menu: {
    position: 'absolute',
    minWidth: 220,
    paddingVertical: space.xs,
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  item: {
    minHeight: sizes.touch,
    justifyContent: 'center',
    paddingHorizontal: space.l,
  },
  itemActive: {
    backgroundColor: colors.surfaceAlt,
  },
  itemLabel: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.primary,
  },
});
