import { Href, useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { isSecretariat, Role, useAuth } from '../auth/AuthProvider';
import { colors, fonts, sizes, space, textSize } from '../theme';
import { isActive } from './isActive';

const isAdmin = (roles: Role[]) => roles.includes('admin');

const tabs = [
  { key: 'activites', label: 'Activités et créneaux', href: '/admin/activites', shownTo: isAdmin },
  { key: 'formules', label: 'Formules et prix', href: '/admin/formules', shownTo: isAdmin },
  { key: 'fermetures', label: 'Fermetures', href: '/admin/fermetures', shownTo: isSecretariat },
  { key: 'employes', label: 'Employés', href: '/admin/employes', shownTo: isAdmin },
] as const satisfies readonly { key: string; label: string; href: Href; shownTo: (roles: Role[]) => boolean }[];

// The settings screens under the menu's Réglages. A secretary only sees closures: no tabs for a single screen.
export function SettingsTabs({ active }: { active: (typeof tabs)[number]['key'] }) {
  const router = useRouter();
  const { roles } = useAuth();
  const shown = tabs.filter((tab) => tab.shownTo(roles));
  if (shown.length < 2) return null;

  return (
    <View role="tablist" style={styles.tabs}>
      {shown.map((tab) => {
        const current = tab.key === active;
        return (
          <Pressable
            key={tab.key}
            role="tab"
            aria-selected={current}
            onPress={() => router.navigate(tab.href)}
            style={(state) => [styles.tab, current && styles.tabActive, !current && isActive(state) && styles.tabHovered]}
          >
            <Text style={[styles.label, current && styles.labelActive]}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: space.xl,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  tab: {
    minHeight: 48,
    justifyContent: 'center',
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
    marginBottom: -sizes.border,
  },
  tabActive: {
    borderBottomColor: colors.primary,
  },
  tabHovered: {
    borderBottomColor: colors.border,
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: textSize.body,
    color: colors.muted,
  },
  labelActive: {
    color: colors.primary,
  },
});
