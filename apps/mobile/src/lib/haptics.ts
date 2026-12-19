import * as Haptics from "expo-haptics";
import { Platform } from "react-native";
import { prefs } from "./prefs";

const on = () => Platform.OS !== "web" && prefs.get().haptics;
const run = (f: () => Promise<void>) => { if (on()) void f().catch(() => {}); };
/** Selection tick: taps, object changes. Never on scroll. */
export const tap = () => run(() => Haptics.selectionAsync());
/** Light impact: the capture. */
export const capture = () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
/** Soft impact: unknown or ambiguous result, nothing celebrates. */
export const soft = () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft));
export const success = () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
export const warn = () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
