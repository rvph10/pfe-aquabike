import { Stack } from 'expo-router';

import { useAuth } from '../../auth/AuthProvider';

// On the web the header of each screen links these pages: no tab bar.
export default function TabsLayout() {
  const { status } = useAuth();
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="planning" />
      <Stack.Protected guard={status !== 'signedIn'} redirectTo="/profil">
        <Stack.Screen name="compte" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'signedIn'} redirectTo="/">
        <Stack.Screen name="mes-reservations" />
        <Stack.Screen name="mes-cartes" />
        <Stack.Screen name="profil" />
      </Stack.Protected>
    </Stack>
  );
}
