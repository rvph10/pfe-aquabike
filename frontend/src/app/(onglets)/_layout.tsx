import { NativeTabs } from 'expo-router/native-tabs';

import { useSeanceAlerts } from '../../alerts/SeanceAlerts';
import { colors, fonts } from '../../theme';

// Started without a link, the app opens on the planning rather than on the prices.
export const unstable_settings = { anchor: 'planning' };

// Only a signed-in user sees the tabs: the app has no visitor access.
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
    name: '(tarifs)',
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
  const { offers, cancelled } = useSeanceAlerts();
  const badge = offers + cancelled;
  return (
    <NativeTabs
      // Red while a place waits for an answer, as it expires; orange for cancellations only.
      badgeBackgroundColor={offers > 0 ? colors.error : colors.warning}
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
          {tab.name === 'mes-reservations' && badge > 0 && <NativeTabs.Trigger.Badge>{String(badge)}</NativeTabs.Trigger.Badge>}
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}
