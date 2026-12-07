import { Stack } from 'expo-router';
import { Platform } from 'react-native';

import { colors, fonts } from '../theme';

// Each tab of the app keeps its own stack, for a native header with its title always in view: on iOS 26 the large
// title stayed blank until the page scrolled. The website has its own header on every page.
export function TabStack({ title }: { title: string }) {
  return (
    <Stack
      screenOptions={
        Platform.OS === 'web'
          ? { headerShown: false }
          : {
              headerShadowVisible: false,
              headerStyle: { backgroundColor: colors.surface },
              headerTintColor: colors.primary,
              headerTitleStyle: { fontFamily: fonts.extrabold, color: colors.primary },
              headerBackTitle: 'Retour',
            }
      }
    >
      <Stack.Screen name="index" options={{ title }} />
    </Stack>
  );
}
