import Constants from 'expo-constants';
import { Platform } from 'react-native';

const PORT = 8100;

/**
 * EXPO_PUBLIC_API_URL when it is set (production). In development the backend runs on the same
 * computer as Expo, so a phone on the same Wi-Fi finds it without any setup.
 */
function resolveBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  const host = Platform.OS === 'web' ? globalThis.location?.hostname : Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host || 'localhost'}:${PORT}`;
}

export const baseUrl = resolveBaseUrl();
