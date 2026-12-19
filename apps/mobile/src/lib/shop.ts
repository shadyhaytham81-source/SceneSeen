import { Linking, Platform } from "react-native";
import * as WebBrowser from "expo-web-browser";
import type { Label } from "@sceneseen/api-client";
import { API_ORIGIN } from "../config";
import { tap } from "./haptics";
import { loadSessionId } from "./events";
import { prefsKV } from "./storage";

export interface ShopContext { episode?: string; label?: Label; scan?: string; object?: string; rank?: number; recommendation?: string }

/** The attributed redirect: GET /r/{product_id}?s=surface&l=exact|similar&e=episode&scan=&rec=&o=&rank=&sid= . The destination is chosen by the server from the stored product link only. */
export function shopUrl(productId: string, c: ShopContext = {}, sid?: string, origin: string = API_ORIGIN): string {
  const q: [string, string | number | undefined][] = [["s", "mobile"], ["l", c.label], ["e", c.episode], ["scan", c.scan], ["rec", c.recommendation], ["o", c.object], ["rank", c.rank], ["sid", sid]];
  const s = q.filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&");
  return `${origin}/r/${encodeURIComponent(productId)}?${s}`;
}

/** Haptic on tap, then the store through the tracked redirect in the in-app browser (the browser tab on web). Never throws. */
export async function openStore(productId: string, c: ShopContext = {}) {
  tap();
  const sid = await loadSessionId(prefsKV).catch(() => undefined);
  const url = shopUrl(productId, c, sid);
  try { if (Platform.OS === "web") await Linking.openURL(url); else await WebBrowser.openBrowserAsync(url); } catch { await Linking.openURL(url).catch(() => {}); }
}
