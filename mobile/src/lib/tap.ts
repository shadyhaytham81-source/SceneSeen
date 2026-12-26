import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

/** A small tick in the hand when something is chosen. */
export const tick = () => {
  if (Platform.OS !== 'web') void Haptics.selectionAsync().catch(() => {});
};
