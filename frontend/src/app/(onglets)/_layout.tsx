import { NativeTabs } from 'expo-router/native-tabs';

import { colors, fonts } from '../../theme';

// Started without a link, the app opens on the planning rather than on the prices.
export const unstable_settings = { anchor: 'planning' };

// The same five tabs signed in or not: a change of tabs would reset the tab bar. A visitor gets a sign-in invite
// in the tabs that need an account.
const tabs = [
  {
    name: 'planning',
    label: 'Planning',
    icon: require('../../../assets/images/tabs/planning.png'),
    selected: require('../../../assets/images/tabs/planning-selected.png'),
  },
  {
    name: 'mes-reservations',
    label: 'Réservations',
    icon: require('../../../assets/images/tabs/reservations.png'),
    selected: require('../../../assets/images/tabs/reservations-selected.png'),
  },
  {
    name: 'mes-cartes',
    label: 'Cartes',
    icon: require('../../../assets/images/tabs/cartes.png'),
    selected: require('../../../assets/images/tabs/cartes-selected.png'),
  },
  {
    name: 'index',
    label: 'Tarifs',
    icon: require('../../../assets/images/tabs/tarifs.png'),
    selected: require('../../../assets/images/tabs/tarifs-selected.png'),
  },
  {
    name: 'profil',
    label: 'Compte',
    icon: require('../../../assets/images/tabs/compte.png'),
    selected: require('../../../assets/images/tabs/compte-selected.png'),
  },
];

export default function TabsLayout() {
  return (
    <NativeTabs
      tintColor={colors.primary}
      iconColor={{ default: colors.muted, selected: colors.primary }}
      labelStyle={{
        default: { fontFamily: fonts.semibold, color: colors.muted },
        selected: { fontFamily: fonts.semibold, color: colors.primary },
      }}
    >
      {tabs.map((tab) => (
        <NativeTabs.Trigger key={tab.name} name={tab.name}>
          <NativeTabs.Trigger.Label>{tab.label}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon src={{ default: tab.icon, selected: tab.selected }} />
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}
