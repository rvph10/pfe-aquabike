import { Poppins_400Regular } from '@expo-google-fonts/poppins/400Regular';
import { Poppins_600SemiBold } from '@expo-google-fonts/poppins/600SemiBold';
import { Poppins_700Bold } from '@expo-google-fonts/poppins/700Bold';
import { Poppins_800ExtraBold } from '@expo-google-fonts/poppins/800ExtraBold';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';

import { AuthProvider, isStaff, useAuth } from '../auth/AuthProvider';
import { CartProvider } from '../cart/CartProvider';
import { CartButton } from '../components/CartButton';
import { CartDrawer } from '../components/CartDrawer';

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Poppins_400Regular,
    Poppins_600SemiBold,
    Poppins_700Bold,
    Poppins_800ExtraBold,
  });

  if (!fontsLoaded) return null;

  return (
    <AuthProvider>
      <CartProvider>
        <Screens />
        <CartButton />
        <CartDrawer />
      </CartProvider>
    </AuthProvider>
  );
}

function Screens() {
  const { status, roles, profileRequired } = useAuth();
  if (status === 'loading') return null;

  const signedIn = status === 'signedIn';
  // Where a screen the user may not open sends them, signing in included; always a screen they may open.
  // The front desk lands on the day's sessions.
  const fallback = signedIn && profileRequired ? '/complete-profile' : signedIn && isStaff(roles) ? '/accueil/aujourdhui' : '/';
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!signedIn || !profileRequired} redirectTo={fallback}>
        <Stack.Screen name="index" />
        <Stack.Screen name="planning" />
        <Stack.Screen name="place/[jeton]" />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn} redirectTo={fallback}>
        <Stack.Screen name="login" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !profileRequired} redirectTo={fallback}>
        <Stack.Screen name="paiement" />
        <Stack.Screen name="paiement-reussi" />
        <Stack.Screen name="declarer-maladie" />
        <Stack.Screen name="profil" />
        <Stack.Screen name="seance/[id]" />
        <Stack.Screen name="mes-reservations" />
        <Stack.Screen name="mes-cartes" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && isStaff(roles)} redirectTo={fallback}>
        <Stack.Screen name="accueil/aujourdhui" />
        <Stack.Screen name="accueil/clients" />
        <Stack.Screen name="accueil/nouveau-client" />
        <Stack.Screen name="accueil/vente" />
        <Stack.Screen name="accueil/reservation" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && roles.includes('admin')} redirectTo={fallback}>
        <Stack.Screen name="admin/activites" />
        <Stack.Screen name="admin/employes" />
        <Stack.Screen name="admin/fermetures" />
        <Stack.Screen name="admin/formules" />
        <Stack.Screen name="admin/statistiques" />
        <Stack.Screen name="admin/suspensions" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && profileRequired} redirectTo={fallback}>
        <Stack.Screen name="complete-profile" />
      </Stack.Protected>
    </Stack>
  );
}
