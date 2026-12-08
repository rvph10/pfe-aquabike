import * as SecureStore from 'expo-secure-store';

const KEY = 'kineline.cancelledSeen';

// The cancelled sessions the client has already looked at, so that their badge does not come back.
export async function loadSeen(): Promise<number[]> {
  return JSON.parse((await SecureStore.getItemAsync(KEY)) ?? '[]') as number[];
}

export async function saveSeen(ids: number[]): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(ids));
}
