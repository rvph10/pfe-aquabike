import { Poppins_400Regular } from '@expo-google-fonts/poppins/400Regular';
import { Poppins_600SemiBold } from '@expo-google-fonts/poppins/600SemiBold';
import { Poppins_700Bold } from '@expo-google-fonts/poppins/700Bold';
import { Poppins_800ExtraBold } from '@expo-google-fonts/poppins/800ExtraBold';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { Platform } from 'react-native';

import { AuthProvider, isStaff, useAuth } from '../auth/AuthProvider';
import { CartProvider } from '../cart/CartProvider';
import { CartButton } from '../components/CartButton';
import { CartDrawer } from '../components/CartDrawer';
import { useWelcome, WelcomeProvider } from '../welcome/WelcomeProvider';
import { colors, fonts } from '../theme';

// On a phone, screens opened above the tabs get the iOS header and its back button; the web keeps its own header.
const pushed = {
  headerShown: Platform.OS !== 'web',
  headerBackTitle: 'Retour',
  headerTintColor: colors.primary,
  headerTitleStyle: { fontFamily: fonts.semibold, color: colors.text },
  headerBackTitleStyle: { fontFamily: fonts.regular },
};

// In the app a session opens in a sheet over the planning, closed by swiping it down.
const sheet =
  Platform.OS === 'web'
    ? { headerShown: false }
    : {
        presentation: 'formSheet' as const,
        // Android sizes the sheet to the session, iOS lays it out at a fixed height: either way its button stays in view.
        sheetAllowedDetents: Platform.OS === 'android' ? ('fitToContents' as const) : [0.85],
        sheetGrabberVisible: true,
        headerShown: false,
      };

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
      <WelcomeProvider>
        <CartProvider>
          <Screens />
          <CartButton />
          <CartDrawer />
        </CartProvider>
      </WelcomeProvider>
    </AuthProvider>
  );
}

function Screens() {
  const { status, roles, profileRequired } = useAuth();
  const { seen } = useWelcome();
  if (status === 'loading' || seen === undefined) return null;

  const signedIn = status === 'signedIn';
  // First launch of the app, before signing in: the welcome screen comes before everything else.
  const welcome = !signedIn && !seen;
  // Where a screen the user may not open sends them, signing in included; always a screen they may open.
  // The front desk lands on the day's sessions; in the app, everyone else on the planning.
  const fallback =
    signedIn && profileRequired
      ? '/complete-profile'
      : signedIn && isStaff(roles)
        ? '/accueil/aujourdhui'
        : welcome
          ? '/bienvenue'
          : Platform.OS === 'web'
            ? '/'
            : '/planning';
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={welcome} redirectTo="/planning">
        <Stack.Screen name="bienvenue" />
      </Stack.Protected>
      <Stack.Protected guard={(!signedIn || !profileRequired) && !welcome} redirectTo={fallback}>
        <Stack.Screen name="(onglets)" />
      </Stack.Protected>
      {/* Opened from an email: no welcome screen in the way. */}
      <Stack.Protected guard={!signedIn || !profileRequired} redirectTo={fallback}>
        <Stack.Screen name="place/[jeton]" options={{ ...pushed, title: 'Place libérée' }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn} redirectTo={fallback}>
        <Stack.Screen name="login" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !profileRequired} redirectTo={fallback}>
        <Stack.Screen name="paiement" options={{ ...pushed, title: 'Paiement' }} />
        {/* Nothing to go back to once paid. */}
        <Stack.Screen name="paiement-reussi" options={{ ...pushed, title: 'Paiement', headerBackVisible: false, gestureEnabled: false }} />
        <Stack.Screen name="declarer-maladie" options={{ ...pushed, title: 'Déclarer une maladie' }} />
        <Stack.Screen name="seance/[id]" options={sheet} />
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
