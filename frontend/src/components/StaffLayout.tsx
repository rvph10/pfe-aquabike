import { Href, useFocusEffect, useRouter } from 'expo-router';
import { ReactNode, useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '../api/client';
import { isSecretariat, Role, useAuth } from '../auth/AuthProvider';
import { Button } from './Button';
import { CartButtonSpacer } from './CartButton';
import { isActive } from './isActive';
import { colors, fonts, sizes, space, textSize } from '../theme';
import { LinkButton } from './LinkButton';
import { Logo } from './Logo';
import { Tag } from './Tag';

const WIDE = 900;

type Link = { key: string; label: string; href: Href; shownTo: (roles: Role[]) => boolean };

const isAdmin = (roles: Role[]) => roles.includes('admin');

// One flat menu: the front desk sees the first three links, the secretariat the requests and the settings it may change.
const links = [
  { key: 'aujourdhui', label: "Aujourd'hui", href: '/accueil/aujourdhui', shownTo: () => true },
  { key: 'planning', label: 'Planning', href: '/accueil/planning', shownTo: () => true },
  { key: 'clients', label: 'Clients', href: '/accueil/clients', shownTo: () => true },
  { key: 'demandes', label: 'Demandes', href: '/admin/suspensions', shownTo: isSecretariat },
  { key: 'statistiques', label: 'Statistiques', href: '/admin/statistiques', shownTo: isAdmin },
  { key: 'reglages', label: 'Réglages', href: '/admin/activites', shownTo: isSecretariat },
] as const satisfies readonly Link[];

export type Section = (typeof links)[number]['key'];

const roleLabels: [Role, string][] = [
  ['admin', 'Administration'],
  ['secretaire', 'Secrétariat'],
  ['accueil', 'Accueil'],
];

// The requests to check and who is signed in. Without them the menu still works: a failed call only hides them.
function useMenuInfo(reviewsRequests: boolean, pendingRequests: number | undefined) {
  const [pending, setPending] = useState<number>();
  const [name, setName] = useState<string>();

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<{ prenom: string; nom: string }>('/me', { signal: controller.signal }).then(
        (me) => setName(`${me.prenom} ${me.nom}`),
        () => setName(undefined),
      );
      if (reviewsRequests) {
        api<unknown[]>('/suspensions/demandes?traitees=false', { signal: controller.signal }).then(
          (demandes) => setPending(demandes.length),
          () => setPending(undefined),
        );
      }
      return () => controller.abort();
    }, [reviewsRequests]),
  );

  return { name, pending: pendingRequests ?? pending };
}

// Staff screens: menu on the left on a computer, on top on a phone, and above each screen the client search and
// a new sale, the two things the desk does from anywhere. The requests screen gives its own count to check, so the
// menu follows its decisions.
export function StaffLayout({
  active,
  pendingRequests,
  children,
}: {
  // Vente has no link: "Nouvelle vente" opens it, and is hidden there.
  active?: Section | 'vente';
  pendingRequests?: number;
  children: ReactNode;
}) {
  const router = useRouter();
  const { signOut, roles } = useAuth();
  const { width } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  const wide = width >= WIDE;
  const { name, pending } = useMenuInfo(isSecretariat(roles), pendingRequests);
  const role = roleLabels.find(([key]) => roles.includes(key))?.[1];
  const searchClient = () => router.navigate({ pathname: '/accueil/clients', params: { chercher: String(Date.now()) } });

  // On a computer at the desk, / opens the client search from any screen, unless the employee is typing.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const typing = target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if (event.key !== '/' || typing || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      searchClient();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  return (
    <View style={[styles.root, wide && styles.rootWide, { paddingTop: top }]}>
      <View role="navigation" style={[styles.menu, wide && styles.menuWide]}>
        <Pressable accessibilityRole="link" accessibilityLabel="Site Kineline" onPress={() => router.navigate('/')} style={styles.logo}>
          <Logo height={28} />
        </Pressable>
        <View style={wide ? styles.linksWide : styles.links}>
          {links
            .filter((link) => link.shownTo(roles))
            .map((link) => {
              const current = link.key === active;
              const count = link.key === 'demandes' && pending !== undefined && pending > 0 ? pending : undefined;
              return (
                <Pressable
                  key={link.key}
                  accessibilityRole="link"
                  accessibilityLabel={count === undefined ? link.label : `${link.label}, ${count} à traiter`}
                  aria-selected={current}
                  onPress={() => router.navigate(link.key === 'reglages' && !isAdmin(roles) ? '/admin/fermetures' : link.href)}
                  style={(state) => [styles.link, current ? styles.linkActive : isActive(state) && styles.linkHovered]}
                >
                  <Text style={[styles.linkLabel, current && styles.linkLabelActive]}>{link.label}</Text>
                  {count !== undefined && (
                    <View>
                      <Tag label={String(count)} tone="danger" />
                    </View>
                  )}
                </Pressable>
              );
            })}
        </View>
        <View style={wide ? styles.footer : styles.footerNarrow}>
          {wide && name !== undefined && <Text style={styles.name}>{name}</Text>}
          {wide && role !== undefined && <Text style={styles.role}>{role}</Text>}
          <LinkButton label="Se déconnecter" onPress={signOut} />
        </View>
      </View>
      <ScrollView automaticallyAdjustKeyboardInsets style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={[styles.tools, wide && styles.toolsWide]}>
          {active !== 'clients' && (
            <Pressable
              accessibilityRole="search"
              accessibilityLabel="Chercher un client"
              onPress={searchClient}
              style={(state) => [styles.search, isActive(state) && styles.searchHovered]}
            >
              <Text style={styles.searchLabel}>Chercher un client</Text>
              {wide && Platform.OS === 'web' && <Text style={styles.key}>/</Text>}
            </Pressable>
          )}
          {active !== 'vente' && (
            <View style={wide && styles.saleWide}>
              <Button label="Nouvelle vente" onPress={() => router.navigate('/accueil/vente')} />
            </View>
          )}
        </View>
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
  // On a phone the links wrap instead of running off the screen.
  links: {
    maxWidth: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  linksWide: {
    marginTop: space.xl,
    gap: space.xs,
  },
  link: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.s,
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
  name: {
    fontFamily: fonts.semibold,
    fontSize: textSize.small,
    color: colors.text,
  },
  role: {
    paddingBottom: space.s,
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.muted,
  },
  footerNarrow: {
    marginLeft: 'auto',
  },
  tools: {
    gap: space.m,
  },
  toolsWide: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  search: {
    height: sizes.control,
    minWidth: 280,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.m,
    paddingHorizontal: space.l,
    borderWidth: sizes.border,
    borderColor: colors.muted,
    backgroundColor: colors.surface,
  },
  searchHovered: {
    borderColor: colors.primary,
  },
  searchLabel: {
    fontFamily: fonts.regular,
    fontSize: textSize.body,
    color: colors.muted,
  },
  key: {
    minWidth: 24,
    paddingHorizontal: space.xs,
    borderWidth: sizes.border,
    borderColor: colors.border,
    textAlign: 'center',
    fontFamily: fonts.semibold,
    fontSize: textSize.small,
    color: colors.muted,
  },
  saleWide: {
    minWidth: 220,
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
