import type { Me } from "@sceneseen/api-client";

export type Intent = "watch" | "brand" | "production";
const KEY = "ss.signup-intent";
const PAGE: Record<Exclude<Intent, "watch">, string> = { brand: "/for-brands#apply", production: "/for-productions#apply" };

/** Remember what a new account chose, for that account only, so an e-mail confirmation in between does not lose it. */
export function rememberIntent(intent: Intent, email: string) {
  try { if (intent === "watch") localStorage.removeItem(KEY); else localStorage.setItem(KEY, JSON.stringify([intent, email.trim().toLowerCase()])); } catch { /* storage blocked */ }
}

/** Where a new account goes first: its application page, once, unless it already belongs to that kind of organisation. Someone else signing in on this browser is not redirected. */
export function takeIntent(me: Me): string | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    let saved: unknown = null;
    try { saved = JSON.parse(raw); } catch { /* the older plain value names no account: drop it */ }
    const [intent, email] = Array.isArray(saved) ? saved : [];
    if (intent !== "brand" && intent !== "production") { localStorage.removeItem(KEY); return null; }
    if (email !== me.email.toLowerCase()) return null;
    localStorage.removeItem(KEY);
    return me.organizations.some((o) => o.kind === intent) ? null : PAGE[intent as "brand" | "production"];
  } catch { return null; }
}
