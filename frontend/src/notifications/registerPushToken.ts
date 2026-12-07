import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { api } from '../api/client';

// Sends this phone's push token to the signed-in account. Returns false when notifications are not allowed.
// `ask` shows the system prompt if the client has not answered it yet.
export async function registerPushToken(ask: boolean): Promise<boolean> {
  // Android 13 and later only show the prompt once the app has a channel.
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Séances',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }

  let { granted, canAskAgain } = await Notifications.getPermissionsAsync();
  if (!granted && ask && canAskAgain) {
    ({ granted } = await Notifications.requestPermissionsAsync());
  }
  if (!granted) return false;

  const { data } = await Notifications.getExpoPushTokenAsync({ projectId: Constants.easConfig?.projectId });
  await api('/me/push-tokens', { method: 'POST', body: { jeton: data } });
  return true;
}
