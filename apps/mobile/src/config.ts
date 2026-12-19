import Constants from "expo-constants";
import { Platform } from "react-native";

/** Pure so it can be tested: on a real device "localhost" is the phone, so use the dev machine that serves the bundle. */
export function resolveApiUrl(env: string | undefined, hostUri: string | undefined | null, platform: string): string {
  const fallback = "http://localhost:8000";
  const base = (env && env.trim() ? env.trim() : fallback).replace(/\/$/, "");
  const m = /^(https?:\/\/)(localhost|127\.0\.0\.1)(:\d+)?$/i.exec(base);
  if (!m || !hostUri || platform === "web") return base;
  const host = hostUri.split(":")[0];
  if (!host || host === "localhost" || host === "127.0.0.1") return base;
  return `${m[1]}${host}${m[3] ?? ""}`;
}

const hostUri = (Constants.expoConfig as { hostUri?: string } | null)?.hostUri ?? (Constants as unknown as { expoGoConfig?: { debuggerHost?: string } }).expoGoConfig?.debuggerHost;
/** Origin of the API, with no trailing slash. */
export const API_ORIGIN = resolveApiUrl(process.env.EXPO_PUBLIC_API_URL, __DEV__ ? hostUri : null, Platform.OS);
export const API_BASE = `${API_ORIGIN}/api/v1`;
/** Public web app (used for share links and to accept https QR links). */
export const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? "http://localhost:3000").replace(/\/$/, "");

/** Media URLs are absolute and may point at "localhost" from the server's point of view. Re-point them at the API we actually reach. */
export function mediaUrl(u: string | null | undefined, origin: string = API_ORIGIN): string | null {
  if (!u) return null;
  return u.replace(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i, origin);
}
