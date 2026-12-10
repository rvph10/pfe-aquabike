import { Poppins_400Regular } from '@expo-google-fonts/poppins/400Regular';
import { Poppins_600SemiBold } from '@expo-google-fonts/poppins/600SemiBold';
import { Poppins_700Bold } from '@expo-google-fonts/poppins/700Bold';
import { Poppins_800ExtraBold } from '@expo-google-fonts/poppins/800ExtraBold';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { Platform } from 'react-native';

import { SeanceAlertsProvider } from '../alerts/SeanceAlerts';
import { AuthProvider, isSecretariat, isStaff, useAuth } from '../auth/AuthProvider';
import { CartProvider } from '../cart/CartProvider';
import { CartButton } from '../components/CartButton';
import { CartDrawer } from '../components/CartDrawer';
import { colors, fonts, sizes } from '../theme';

// A keyboard focus ring for every button and link of the website (WCAG 2.4.7). The white ring keeps it visible on
// the teal sections. Fields draw their own focus.
if (Platform.OS === 'web') {
  const style = document.createElement('style');
  style.textContent = `:focus-visible:not(input):not(textarea) {
    outline: ${sizes.focus}px solid ${colors.primary};
    outline-offset: ${sizes.focus}px;
    box-shadow: 0 0 0 ${sizes.focus}px ${colors.surface};
  }`;
  document.head.append(style);
}

// On a phone, screens opened above the tabs get the iOS header and its back button; the web keeps its own header.
const pushed = {
  headerShown: Platform.OS !== 'web',
  headerBackTitle: 'Retour',
  headerTintColor: colors.primary,
  headerTitleStyle: { fontFamily: fonts.semibold, color: colors.text },
  headerBackTitleStyle: { fontFamily: fonts.regular },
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
      <SeanceAlertsProvider>
        <CartProvider>
          <Screens />
          {Platform.OS === 'web' && <CartButton />}
          {Platform.OS === 'web' && <CartDrawer />}
        </CartProvider>
      </SeanceAlertsProvider>
    </AuthProvider>
  );
}

function Screens() {
  const { status, roles, profileRequired } = useAuth();
  if (status === 'loading') return null;

  const signedIn = status === 'signedIn';
  // The app has no visitor access: signed out, it only shows the sign-in. The website lets visitors see the planning and prices.
  const app = Platform.OS !== 'web';
  // Where a screen the user may not open sends them, signing in included; always a screen they may open.
  // The front desk lands on the day's sessions; in the app, everyone else on the planning.
  const fallback =
    signedIn && profileRequired
      ? '/complete-profile'
      : signedIn && isStaff(roles)
        ? '/accueil/aujourdhui'
        : !app
          ? '/'
          : signedIn
            ? '/planning'
            : '/login';
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={app ? signedIn && !profileRequired : !signedIn || !profileRequired} redirectTo={fallback}>
        <Stack.Screen name="(onglets)" />
      </Stack.Protected>
      {/* Opened from an email: signed out, the page asks to sign in, then the API checks the offer is the client's. */}
      <Stack.Protected guard={!signedIn || !profileRequired} redirectTo={fallback}>
        <Stack.Screen name="place/[jeton]" options={{ ...pushed, title: 'Place libérée' }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn} redirectTo={fallback}>
        <Stack.Screen name="login" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !profileRequired} redirectTo={fallback}>
        <Stack.Screen name="paiement" options={{ ...pushed, title: 'Ma commande' }} />
        {/* Nothing to go back to once paid. */}
        <Stack.Screen name="paiement-reussi" options={{ ...pushed, title: 'Paiement', headerBackVisible: false, gestureEnabled: false }} />
        <Stack.Screen name="declarer-maladie" options={{ ...pushed, title: 'Déclarer une maladie' }} />
        <Stack.Screen name="seance/[id]" options={{ ...pushed, title: 'Séance' }} />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && isStaff(roles)} redirectTo={fallback}>
        <Stack.Screen name="accueil/aujourdhui" />
        <Stack.Screen name="accueil/planning" />
        <Stack.Screen name="accueil/clients" />
        <Stack.Screen name="accueil/nouveau-client" />
        <Stack.Screen name="accueil/vente" />
        <Stack.Screen name="accueil/reservation" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && isSecretariat(roles)} redirectTo={fallback}>
        <Stack.Screen name="admin/fermetures" />
        <Stack.Screen name="admin/suspensions" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && roles.includes('admin')} redirectTo={fallback}>
        <Stack.Screen name="admin/activites" />
        <Stack.Screen name="admin/employes" />
        <Stack.Screen name="admin/formules" />
        <Stack.Screen name="admin/statistiques" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && profileRequired} redirectTo={fallback}>
        <Stack.Screen name="complete-profile" />
      </Stack.Protected>
    </Stack>
  );
}
