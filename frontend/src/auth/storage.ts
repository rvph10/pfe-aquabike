import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const KEY = 'kineline.refreshToken';

// On the web the refresh token lives in an HttpOnly cookie that JavaScript cannot read.
export async function loadRefreshToken(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  return SecureStore.getItemAsync(KEY);
}

export async function saveRefreshToken(token: string | null): Promise<void> {
  if (Platform.OS === 'web') return;
  if (token === null) await SecureStore.deleteItemAsync(KEY);
  else await SecureStore.setItemAsync(KEY, token);
}

const WELCOMED = 'kineline.welcomed';

// The app's welcome screen shows on the first launch only. The web has none.
export async function loadWelcomed(): Promise<boolean> {
  if (Platform.OS === 'web') return true;
  return (await SecureStore.getItemAsync(WELCOMED)) !== null;
}

export async function saveWelcomed(): Promise<void> {
  await SecureStore.setItemAsync(WELCOMED, '1');
}
