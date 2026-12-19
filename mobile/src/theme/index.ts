import { useColorScheme } from 'react-native';

import { palettes, type Palette } from './brand';

export * from './brand';

/** Follows the phone's light or dark setting. */
export function usePalette(): Palette {
  return palettes[useColorScheme() === 'light' ? 'light' : 'dark'];
}

export function useIsDark(): boolean {
  return useColorScheme() !== 'light';
}
