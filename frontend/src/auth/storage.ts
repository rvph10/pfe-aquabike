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
