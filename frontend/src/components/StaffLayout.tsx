import { useRouter } from 'expo-router';
import { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isSecretariat, Role, useAuth } from '../auth/AuthProvider';
import { CartButtonSpacer } from './CartButton';
import { isActive } from './isActive';
import { colors, fonts, sizes, space } from '../theme';
import { LinkButton } from './LinkButton';
import { Logo } from './Logo';

const WIDE = 900;

const groups = [
  {
    label: 'Accueil',
    shownTo: () => true,
    links: [
      { key: 'aujourdhui', label: "Aujourd'hui", href: '/accueil/aujourdhui' },
      { key: 'clients', label: 'Clients', href: '/accueil/clients' },
      { key: 'vente', label: 'Vente', href: '/accueil/vente' },
    ],
  },
  {
    label: 'Secrétariat',
    shownTo: isSecretariat,
    links: [
      { key: 'fermetures', label: 'Fermetures', href: '/admin/fermetures' },
      { key: 'suspensions', label: 'Suspensions', href: '/admin/suspensions' },
    ],
  },
  {
    label: 'Admin',
    shownTo: (roles: Role[]) => roles.includes('admin'),
    links: [
      { key: 'activites', label: 'Activités', href: '/admin/activites' },
      { key: 'formules', label: 'Formules', href: '/admin/formules' },
      { key: 'employes', label: 'Employés', href: '/admin/employes' },
      { key: 'statistiques', label: 'Statistiques', href: '/admin/statistiques' },
    ],
  },
] as const;

type Section = (typeof groups)[number]['links'][number]['key'];

// Staff screens: menu on the left on a computer, on top on a phone. Each group only shows to the roles it is for.
export function StaffLayout({ active, children }: { active: Section; children: ReactNode }) {
  const router = useRouter();
  const { signOut, roles } = useAuth();
  const { width } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  const wide = width >= WIDE;

  return (
    <View style={[styles.root, wide && styles.rootWide, { paddingTop: top }]}>
      <View role="navigation" style={[styles.menu, wide && styles.menuWide]}>
        <Pressable accessibilityRole="link" accessibilityLabel="Site Kineline" onPress={() => router.navigate('/')} style={styles.logo}>
          <Logo height={28} />
        </Pressable>
        {groups
          .filter((group) => group.shownTo(roles))
          .map((group) => (
            <View key={group.label} style={styles.group}>
              {wide && <Text style={styles.section}>{group.label}</Text>}
              <View style={wide ? styles.linksWide : styles.links}>
                {group.links.map((link) => {
                  const current = link.key === active;
                  return (
                    <Pressable
                      key={link.key}
                      accessibilityRole="link"
                      aria-selected={current}
                      onPress={() => router.navigate(link.href)}
                      style={(state) => [styles.link, current ? styles.linkActive : isActive(state) && styles.linkHovered]}
                    >
                      <Text style={[styles.linkLabel, current && styles.linkLabelActive]}>{link.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}
        <View style={wide ? styles.footer : styles.footerNarrow}>
          <LinkButton label="Se déconnecter" onPress={signOut} />
        </View>
      </View>
      <ScrollView automaticallyAdjustKeyboardInsets style={styles.scroll} contentContainerStyle={styles.content}>
        {children}
        <CartButtonSpacer />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  rootWide: {
    flexDirection: 'row',
  },
  menu: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: space.xl,
    paddingHorizontal: space.xl,
    paddingVertical: space.s,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  menuWide: {
    width: 260,
    flexDirection: 'column',
    flexWrap: 'nowrap',
    alignItems: 'stretch',
    paddingHorizontal: space.m,
    paddingVertical: space.xl,
    borderBottomWidth: 0,
    borderRightWidth: sizes.border,
    borderRightColor: colors.border,
  },
  logo: {
    minHeight: sizes.touch,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: space.l,
  },
  section: {
    marginTop: space.xl,
    paddingHorizontal: space.l,
    paddingBottom: space.s,
    fontFamily: fonts.bold,
    fontSize: 11,
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  // On a phone a group's links wrap instead of running off the screen.
  group: {
    maxWidth: '100%',
  },
  links: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  linksWide: {
    gap: space.xs,
  },
  link: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: space.l,
  },
  linkActive: {
    backgroundColor: colors.primary,
  },
  linkHovered: {
    backgroundColor: colors.surfaceAlt,
  },
  linkLabel: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.text,
  },
  linkLabelActive: {
    fontFamily: fonts.bold,
    color: colors.surface,
  },
  footer: {
    marginTop: 'auto',
    paddingTop: space.l,
    paddingHorizontal: space.l,
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
  },
  footerNarrow: {
    marginLeft: 'auto',
  },
  scroll: {
    flex: 1,
  },
  content: {
    gap: space.xl,
    padding: space.xl,
    paddingBottom: space.huge,
  },
});
