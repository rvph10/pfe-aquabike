import { Stack } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../../auth/AuthProvider';
import { colors, fonts } from '../../theme';

// expo-router only exports its route guard on Stack; NativeTabs accepts the same component.
const { Protected } = Stack;

// Started without a link, the app opens on the planning rather than on the prices.
export const unstable_settings = { initialRouteName: 'planning' };

export default function TabsLayout() {
  const { status } = useAuth();
  const { top } = useSafeAreaInsets();
  return (
    <>
      <NativeTabs
        tintColor={colors.primary}
        iconColor={{ default: colors.muted, selected: colors.primary }}
        labelStyle={{
          default: { fontFamily: fonts.semibold, color: colors.muted },
          selected: { fontFamily: fonts.semibold, color: colors.primary },
        }}
      >
        <NativeTabs.Trigger name="planning" contentStyle={styles.content}>
          <NativeTabs.Trigger.Label>Planning</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon
            src={{
              default: require('../../../assets/images/tabs/planning.png'),
              selected: require('../../../assets/images/tabs/planning-selected.png'),
            }}
          />
        </NativeTabs.Trigger>
        <Protected guard={status === 'signedIn'} redirectTo="/">
          <NativeTabs.Trigger name="mes-reservations" contentStyle={styles.content}>
            <NativeTabs.Trigger.Label>Réservations</NativeTabs.Trigger.Label>
            <NativeTabs.Trigger.Icon
              src={{
                default: require('../../../assets/images/tabs/reservations.png'),
                selected: require('../../../assets/images/tabs/reservations-selected.png'),
              }}
            />
          </NativeTabs.Trigger>
          <NativeTabs.Trigger name="mes-cartes" contentStyle={styles.content}>
            <NativeTabs.Trigger.Label>Cartes</NativeTabs.Trigger.Label>
            <NativeTabs.Trigger.Icon
              src={{
                default: require('../../../assets/images/tabs/cartes.png'),
                selected: require('../../../assets/images/tabs/cartes-selected.png'),
              }}
            />
          </NativeTabs.Trigger>
        </Protected>
        <NativeTabs.Trigger name="index" contentStyle={styles.content}>
          <NativeTabs.Trigger.Label>Tarifs</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon
            src={{
              default: require('../../../assets/images/tabs/tarifs.png'),
              selected: require('../../../assets/images/tabs/tarifs-selected.png'),
            }}
          />
        </NativeTabs.Trigger>
        <Protected guard={status !== 'signedIn'} redirectTo="/profil">
          <NativeTabs.Trigger name="compte" contentStyle={styles.content}>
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
          <NativeTabs.Trigger name="profil" contentStyle={styles.content}>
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
      {/* The tabs have no header: without this band, scrolled content would pass under the clock. */}
      <View style={[styles.statusBar, { height: top }]} />
    </>
  );
}

// iOS 26 tab bar floats over the screen: keep the end of each page above it.
const TAB_BAR = 49;

const styles = StyleSheet.create({
  content: {
    paddingBottom: TAB_BAR,
    backgroundColor: colors.surface,
  },
  statusBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    pointerEvents: 'none',
    backgroundColor: colors.surface,
  },
});
