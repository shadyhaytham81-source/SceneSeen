import { useEffect } from "react";
import { StyleSheet } from "react-native";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold } from "@expo-google-fonts/inter";
import { IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_600SemiBold, IBMPlexSansArabic_700Bold } from "@expo-google-fonts/ibm-plex-sans-arabic";
import { Feather } from "@expo/vector-icons";
import { color, fontFor } from "../src/theme";
import { Launch } from "../src/components/Launch";
import { loadPrefs, usePrefs } from "../src/lib/prefs";
import { session, useSession } from "../src/lib/api";
import { useT } from "../src/i18n";
import { useHome } from "../src/lib/queries";
import { demo } from "../src/lib/demo";

void SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [fontsReady, fontError] = useFonts({
    Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold,
    IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_600SemiBold, IBMPlexSansArabic_700Bold, ...Feather.font,
  });
  const prefs = usePrefs();
  const { ready: sessionReady } = useSession();
  const { t, locale } = useT();

  useEffect(() => { void loadPrefs(); void session.load(); }, []);
  const ready = (fontsReady || !!fontError) && prefs.ready && sessionReady;
  useEffect(() => { if (ready) void SplashScreen.hideAsync().catch(() => {}); }, [ready]);

  // The demo flag (home.demo) drives the "Demo" labels everywhere, including deep links that never open Home.
  const home = useHome();
  useEffect(() => { if (home.data) demo.set({ on: !!home.data.demo }); }, [home.data]);

  if (!ready) return null;
  const header = {
    headerStyle: { backgroundColor: color.canvas }, headerTintColor: color.text, headerTitleStyle: { fontFamily: fontFor(locale, 700), fontSize: 17 },
    headerShadowVisible: false, contentStyle: { backgroundColor: color.canvas }, headerBackTitle: t("common.back"),
  };
  return (
    <GestureHandlerRootView style={s.root}>
      <StatusBar style="light" />
      <Stack screenOptions={header}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="trending" options={{ title: t("home.trendingShows") }} />
        <Stack.Screen name="shows/[slug]" options={{ title: "", headerTransparent: true }} />
        <Stack.Screen name="episodes/[id]" options={{ title: t("episode.title") }} />
        <Stack.Screen name="scenes/[id]" options={{ title: t("scene.title") }} />
        <Stack.Screen name="products/[id]" options={{ title: t("product.title") }} />
        <Stack.Screen name="brands/[slug]" options={{ title: t("brand.title") }} />
        <Stack.Screen name="q/[code]" options={{ title: t("scan.title") }} />
        <Stack.Screen name="scan/[id]" options={{ title: t("result.title") }} />
        <Stack.Screen name="scan/pick" options={{ title: t("pick.title") }} />
        <Stack.Screen name="history" options={{ title: t("history.title") }} />
        <Stack.Screen name="auth" options={{ title: t("auth.title"), presentation: "modal" }} />
        <Stack.Screen name="settings" options={{ title: t("settings.title") }} />
        <Stack.Screen name="diagnostics" options={{ title: "Diagnostics" }} />
        <Stack.Screen name="privacy" options={{ title: t("privacy.title") }} />
        <Stack.Screen name="+not-found" options={{ title: t("state.notFound") }} />
      </Stack>
      <Launch />
    </GestureHandlerRootView>
  );
}
const s = StyleSheet.create({ root: { flex: 1, backgroundColor: color.canvas } });
