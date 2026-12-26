import { ReadexPro_400Regular } from '@expo-google-fonts/readex-pro/400Regular';
import { ReadexPro_500Medium } from '@expo-google-fonts/readex-pro/500Medium';
import { ReadexPro_600SemiBold } from '@expo-google-fonts/readex-pro/600SemiBold';
import { ReadexPro_700Bold } from '@expo-google-fonts/readex-pro/700Bold';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { copy } from '@/copy';
import { usePalette } from '@/theme';

void SplashScreen.preventAutoHideAsync();

export default function Layout() {
  const c = usePalette();
  const [loaded, error] = useFonts({ ReadexPro_400Regular, ReadexPro_500Medium, ReadexPro_600SemiBold, ReadexPro_700Bold });
  const ready = loaded || !!error; // without the font, the system typeface is used

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;
  return (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false, title: copy.appName, contentStyle: { backgroundColor: c.background } }}>
        {/* The product page brings its own colour in, so it does not slide. */}
        <Stack.Screen name="product/[id]" options={{ animation: 'fade', animationDuration: 160 }} />
      </Stack>
    </>
  );
}
