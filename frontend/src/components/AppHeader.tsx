import { usePathname, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { HostInstance, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { colors, fonts, sizes, space } from '../theme';
import { Button } from './Button';
import { LinkButton } from './LinkButton';
import { Logo } from './Logo';

const WIDE = 900;
const MAX_WIDTH = 1200;

export function AppHeader() {
  const router = useRouter();
  const pathname = usePathname();
  const { status } = useAuth();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;

  return (
    <View style={[styles.header, wide && styles.headerWide]}>
      <View style={styles.inner}>
        <Pressable accessibilityRole="link" accessibilityLabel="Accueil" onPress={() => router.navigate('/')}>
          <Logo height={wide ? 32 : 24} />
        </Pressable>
        <View style={styles.actions}>
          {pathname !== '/' && <LinkButton label="Accueil" onPress={() => router.navigate('/')} />}
          {status === 'signedIn' ? (
            <AccountMenu />
          ) : (
            <View style={styles.signIn}>
              <Button label="Se connecter" onPress={() => router.push('/login')} />
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

// The menu opens in a transparent Modal: it stays above the page, and a tap outside or Escape closes it.
function AccountMenu() {
  const router = useRouter();
  const { signOut } = useAuth();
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
        accessibilityState={{ expanded: anchor !== null }}
        onPress={open}
        style={styles.accountButton}
      >
        <Text style={styles.accountLabel}>Mon compte {anchor === null ? '▾' : '▴'}</Text>
      </Pressable>

      <Modal transparent visible={anchor !== null} animationType="none" onRequestClose={close}>
        <Pressable accessibilityLabel="Fermer le menu" style={StyleSheet.absoluteFill} onPress={close} />
        {anchor !== null && (
          <View role="menu" style={[styles.menu, anchor]}>
            <MenuItem label="Mon profil" onPress={choose(() => router.navigate('/profil'))} />
            <MenuItem label="Déclarer une maladie" onPress={choose(() => router.navigate('/declarer-maladie'))} />
            <MenuItem label="Se déconnecter" onPress={choose(signOut)} />
          </View>
        )}
      </Modal>
    </>
  );
}

function MenuItem({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      role="menuitem"
      accessibilityLabel={label}
      onPress={onPress}
      // `hovered` only exists on web.
      style={(state) => [styles.item, (state.pressed || (state as { hovered?: boolean }).hovered === true) && styles.itemActive]}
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
  headerWide: {
    paddingVertical: space.l,
  },
  inner: {
    width: '100%',
    maxWidth: MAX_WIDTH,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.xl,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xxl,
    marginLeft: 'auto',
  },
  signIn: {
    width: 170,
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
