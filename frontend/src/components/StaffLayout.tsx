import { useFocusEffect, useRouter } from 'expo-router';
import { ReactNode, useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '../api/client';
import { isSecretariat, Role, useAuth } from '../auth/AuthProvider';
import { CartButtonSpacer } from './CartButton';
import { isActive } from './isActive';
import { colors, fonts, sizes, space } from '../theme';
import { isNow, today } from '../utils/dates';
import { LinkButton } from './LinkButton';
import { Logo } from './Logo';
import { Tag } from './Tag';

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

type MenuTag = { label: string; description: string };

// Tags on the menu point to what needs the staff now: a session going on, illness declarations to check.
// Without them the menu still works, so a failed count only hides its tag: the screen shows its own errors.
function useMenuTags(reviewsSuspensions: boolean, pendingSuspensions: number | undefined): Partial<Record<Section, MenuTag>> {
  const [sessionNow, setSessionNow] = useState(false);
  const [pending, setPending] = useState<number>();

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<{ seances: { debut: string; fin: string; annulee: boolean }[] }>(`/presences?jour=${today()}`, {
        signal: controller.signal,
      }).then(
        (jour) => setSessionNow(jour.seances.some((seance) => !seance.annulee && isNow(seance))),
        () => setSessionNow(false),
      );
      if (reviewsSuspensions) {
        api<unknown[]>('/suspensions/demandes?traitees=false', { signal: controller.signal }).then(
          (demandes) => setPending(demandes.length),
          () => setPending(undefined),
        );
      }
      return () => controller.abort();
    }, [reviewsSuspensions]),
  );

  const suspensions = pendingSuspensions ?? pending;
  return {
    aujourdhui: sessionNow ? { label: 'En cours', description: 'une séance en cours' } : undefined,
    suspensions:
      suspensions !== undefined && suspensions > 0
        ? { label: String(suspensions), description: `${suspensions} à traiter` }
        : undefined,
  };
}

// Staff screens: menu on the left on a computer, on top on a phone. Each group only shows to the roles it is for.
// The suspensions screen gives its own count of declarations to check, so the menu follows its decisions.
export function StaffLayout({
  active,
  pendingSuspensions,
  children,
}: {
  active: Section;
  pendingSuspensions?: number;
  children: ReactNode;
}) {
  const router = useRouter();
  const { signOut, roles } = useAuth();
  const { width } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  const wide = width >= WIDE;
  const tags = useMenuTags(isSecretariat(roles), pendingSuspensions);

  // On a computer at the desk, / opens the client search from any screen, unless the employee is typing.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const typing = target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if (event.key !== '/' || typing || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      router.navigate({ pathname: '/accueil/clients', params: { chercher: String(Date.now()) } });
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [router]);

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
                  const tag = tags[link.key];
                  return (
                    <Pressable
                      key={link.key}
                      accessibilityRole="link"
                      accessibilityLabel={tag === undefined ? link.label : `${link.label}, ${tag.description}`}
                      aria-selected={current}
                      onPress={() => router.navigate(link.href)}
                      style={(state) => [styles.link, current ? styles.linkActive : isActive(state) && styles.linkHovered]}
                    >
                      <Text style={[styles.linkLabel, current && styles.linkLabelActive]}>{link.label}</Text>
                      {tag !== undefined && (
                        <View>
                          <Tag label={tag.label} />
                        </View>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}
        <View style={wide ? styles.footer : styles.footerNarrow}>
          {wide && Platform.OS === 'web' && <Text style={styles.hint}>Touche / : chercher un client</Text>}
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
  hint: {
    paddingBottom: space.s,
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.muted,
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
