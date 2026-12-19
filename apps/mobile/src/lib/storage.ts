import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/** Minimal async key-value interface so session and prefs logic can be tested with an in-memory fake. */
export interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  del(key: string): Promise<void>;
}

export function memoryKV(): KV {
  const m = new Map<string, string>();
  return { get: async (k) => m.get(k) ?? null, set: async (k, v) => void m.set(k, v), del: async (k) => void m.delete(k) };
}

const native: KV = {
  get: (k) => SecureStore.getItemAsync(k),
  set: (k, v) => SecureStore.setItemAsync(k, v),
  del: (k) => SecureStore.deleteItemAsync(k),
};

/** Session tokens. Encrypted storage on devices; memory only on web (no safe place for a refresh token in a page). */
export const secureKV: KV = Platform.OS === "web" ? memoryKV() : native;

const local = (): Storage | null => {
  try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; }
};
/** Non-secret preferences: device storage on native, localStorage on web. */
export const prefsKV: KV =
  Platform.OS === "web"
    ? { get: async (k) => local()?.getItem(k) ?? null, set: async (k, v) => void local()?.setItem(k, v), del: async (k) => void local()?.removeItem(k) }
    : native;
