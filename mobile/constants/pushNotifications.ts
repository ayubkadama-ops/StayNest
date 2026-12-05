import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import {
  registerNotificationDevice,
  unregisterNotificationDevice,
} from '@/constants/marketplaceApi';

let registeredToken: string | null = null;

function easProjectId(): string | null {
  const projectId = Constants.easConfig?.projectId
    || Constants.expoConfig?.extra?.eas?.projectId
    || process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  return typeof projectId === 'string' && projectId.trim() ? projectId.trim() : null;
}

async function registerPushDevice(requestPermission: boolean): Promise<boolean> {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') {
    if (requestPermission) throw new Error('Push notifications are available in the iOS and Android app, not the web app.');
    return false;
  }
  const projectId = easProjectId();
  if (!projectId) {
    if (requestPermission) {
      throw new Error('Push setup is incomplete. Configure EXPO_PUBLIC_EAS_PROJECT_ID with the EAS project UUID, then rebuild the app.');
    }
    return false;
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Makazi Go updates',
      importance: Notifications.AndroidImportance.DEFAULT,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#087f5b',
    });
  }
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted && (requestPermission || permission.status === 'undetermined')) {
    permission = await Notifications.requestPermissionsAsync();
  }
  if (!permission.granted && !requestPermission) return false;
  if (!permission.granted) {
    throw new Error('Notification permission was not granted. Enable notifications in your device settings to receive booking updates.');
  }

  const token = await Notifications.getExpoPushTokenAsync({ projectId });
  await registerNotificationDevice(token.data, Platform.OS);
  registeredToken = token.data;
  return true;
}

export async function enablePushNotifications(): Promise<void> {
  await registerPushDevice(true);
}

export async function registerPushNotificationsIfPermitted(): Promise<boolean> {
  return registerPushDevice(false);
}

export async function disablePushNotifications(): Promise<void> {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;
  const projectId = easProjectId();
  if (!projectId) {
    throw new Error('Push setup is incomplete. Configure EXPO_PUBLIC_EAS_PROJECT_ID before disabling registered push notifications.');
  }
  const token = registeredToken || (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  await unregisterNotificationDevice(token);
  registeredToken = null;
}

export function hasPushProjectConfiguration(): boolean {
  return easProjectId() !== null;
}
