import { I18nManager, Platform } from "react-native";
import { createStore, useStore } from "./store";
import { prefsKV } from "./storage";

export type Locale = "en" | "ar";
export interface Prefs { ready: boolean; onboarded: boolean; locale: Locale; haptics: boolean; needsReload: boolean }
const KEY = "sceneseen.prefs.v1";

const deviceLocale = (): Locale => {
  try { return Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith("ar") ? "ar" : "en"; } catch { return "en"; }
};

export const prefs = createStore<Prefs>({ ready: false, onboarded: false, locale: "en", haptics: true, needsReload: false });
export const usePrefs = () => useStore(prefs);

/** RTL is applied by the native layer at start-up: after a switch the app needs a restart to mirror fully. */
export function applyDirection(locale: Locale) {
  const rtl = locale === "ar";
  if (Platform.OS === "web") {
    if (typeof document !== "undefined") { document.documentElement.dir = rtl ? "rtl" : "ltr"; document.documentElement.lang = locale; }
    return false;
  }
  I18nManager.allowRTL(true);
  if (I18nManager.isRTL !== rtl) { I18nManager.forceRTL(rtl); return true; }
  return false;
}

const save = () => { const { onboarded, locale, haptics } = prefs.get(); return prefsKV.set(KEY, JSON.stringify({ onboarded, locale, haptics })); };

export async function loadPrefs() {
  let saved: Partial<Prefs> = {};
  try { const raw = await prefsKV.get(KEY); if (raw) saved = JSON.parse(raw) as Partial<Prefs>; } catch { /* first run */ }
  const locale: Locale = saved.locale === "ar" || saved.locale === "en" ? saved.locale : deviceLocale();
  const needsReload = applyDirection(locale);
  prefs.set({ ready: true, onboarded: !!saved.onboarded, locale, haptics: saved.haptics !== false, needsReload });
}
export const setOnboarded = () => { prefs.set({ onboarded: true }); return save(); };
export const setHaptics = (haptics: boolean) => { prefs.set({ haptics }); return save(); };
export function setLocale(locale: Locale) {
  const needsReload = applyDirection(locale);
  prefs.set({ locale, needsReload: needsReload || prefs.get().needsReload });
  return save();
}
