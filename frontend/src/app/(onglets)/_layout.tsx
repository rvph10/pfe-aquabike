import { NativeTabs } from 'expo-router/native-tabs';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts } from '../../theme';

// Started without a link, the app opens on the planning rather than on the prices.
export const unstable_settings = { anchor: 'planning' };

const TAB_BAR = 49;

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
  const { top, bottom } = useSafeAreaInsets();
  const ios = Platform.OS === 'ios';
  // The tabs have no header, and the iOS 26 tab bar floats over the screen. iOS's automatic insets were wrong
  // for a tab opened after another screen: the page keeps clear of both bars itself.
  const content = { paddingTop: top, paddingBottom: ios ? bottom + TAB_BAR : 0, backgroundColor: colors.surface };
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
        <NativeTabs.Trigger key={tab.name} name={tab.name} disableAutomaticContentInsets={ios} contentStyle={content}>
          <NativeTabs.Trigger.Label>{tab.label}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon src={{ default: tab.icon, selected: tab.selected }} />
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}
