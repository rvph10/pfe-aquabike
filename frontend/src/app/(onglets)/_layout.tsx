import { Stack } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';

import { useAuth } from '../../auth/AuthProvider';
import { colors, fonts } from '../../theme';

// expo-router only exports its route guard on Stack; NativeTabs accepts the same component.
const { Protected } = Stack;

// Started without a link, the app opens on the planning rather than on the prices.
export const unstable_settings = { initialRouteName: 'planning' };

export default function TabsLayout() {
  const { status } = useAuth();
  return (
    <NativeTabs
      tintColor={colors.primary}
      iconColor={{ default: colors.muted, selected: colors.primary }}
      labelStyle={{
        default: { fontFamily: fonts.semibold, color: colors.muted },
        selected: { fontFamily: fonts.semibold, color: colors.primary },
      }}
    >
      <NativeTabs.Trigger name="planning">
        <NativeTabs.Trigger.Label>Planning</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={{
            default: require('../../../assets/images/tabs/planning.png'),
            selected: require('../../../assets/images/tabs/planning-selected.png'),
          }}
        />
      </NativeTabs.Trigger>
      <Protected guard={status === 'signedIn'} redirectTo="/">
        <NativeTabs.Trigger name="mes-reservations">
          <NativeTabs.Trigger.Label>Réservations</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon
            src={{
              default: require('../../../assets/images/tabs/reservations.png'),
              selected: require('../../../assets/images/tabs/reservations-selected.png'),
            }}
          />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="mes-cartes">
          <NativeTabs.Trigger.Label>Cartes</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon
            src={{
              default: require('../../../assets/images/tabs/cartes.png'),
              selected: require('../../../assets/images/tabs/cartes-selected.png'),
            }}
          />
        </NativeTabs.Trigger>
      </Protected>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Tarifs</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={{
            default: require('../../../assets/images/tabs/tarifs.png'),
            selected: require('../../../assets/images/tabs/tarifs-selected.png'),
          }}
        />
      </NativeTabs.Trigger>
      <Protected guard={status !== 'signedIn'} redirectTo="/profil">
        <NativeTabs.Trigger name="compte">
          <NativeTabs.Trigger.Label>Compte</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon
            src={{
              default: require('../../../assets/images/tabs/compte.png'),
              selected: require('../../../assets/images/tabs/compte-selected.png'),
            }}
          />
        </NativeTabs.Trigger>
      </Protected>
      <Protected guard={status === 'signedIn'} redirectTo="/">
        <NativeTabs.Trigger name="profil">
          <NativeTabs.Trigger.Label>Compte</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon
            src={{
              default: require('../../../assets/images/tabs/compte.png'),
              selected: require('../../../assets/images/tabs/compte-selected.png'),
            }}
          />
        </NativeTabs.Trigger>
      </Protected>
    </NativeTabs>
  );
}
