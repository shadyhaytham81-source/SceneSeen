import { ApiError, type Me, type Session } from "@sceneseen/api-client";
import { createStore, useStore } from "./store";
import { secureKV, type KV } from "./storage";

const KEY = "sceneseen.session.v1";
const SKEW_MS = 30_000;

interface Saved { access: string; refresh: string; expiresAt: number; user: Me }
export interface SessionState { ready: boolean; user: Me | null }

/**
 * Holds the tokens and refreshes them. Refresh tokens ROTATE and reusing an old one ends the session on the server,
 * so every caller shares one in-flight refresh and always sends the newest refresh token.
 */
export function createSessionManager(deps: { kv: KV; refresh: (refreshToken: string) => Promise<Session>; now?: () => number }) {
  const now = deps.now ?? Date.now;
  const store = createStore<SessionState>({ ready: false, user: null });
  let tokens: Saved | null = null;
  let inflight: Promise<boolean> | null = null;

  const persist = async () => { if (tokens) await deps.kv.set(KEY, JSON.stringify(tokens)); else await deps.kv.del(KEY); };

  async function set(s: Session) {
    tokens = { access: s.access_token, refresh: s.refresh_token, expiresAt: now() + s.expires_in * 1000, user: s.user };
    store.set({ user: s.user, ready: true });
    await persist();
  }
  async function clear() {
    tokens = null;
    store.set({ user: null, ready: true });
    await persist();
  }
  async function load() {
    try {
      const raw = await deps.kv.get(KEY);
      const t = raw ? (JSON.parse(raw) as Saved) : null;
      tokens = t && t.access && t.refresh ? t : null;
    } catch { tokens = null; }
    store.set({ user: tokens?.user ?? null, ready: true });
  }

  /** Shared by every parallel request. Resolves true when a fresh access token is ready. */
  function refreshOnce(): Promise<boolean> {
    if (inflight) return inflight;
    const rt = tokens?.refresh;
    if (!rt) return Promise.resolve(false);
    inflight = (async () => {
      try {
        const fresh = await deps.refresh(rt);
        if (tokens?.refresh !== rt) return false;        // signed out (or in as somebody else) while waiting: do not bring the old session back
        await set(fresh);
        return true;
      } catch (e) {
        // A definite "no" from the server ends the session. A network blip keeps it so the user is not signed out in a tunnel.
        if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429 && e.status !== 408) await clear();
        return false;
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  async function getToken(): Promise<string | null> {
    if (!tokens) return null;
    if (tokens.expiresAt - now() < SKEW_MS) await refreshOnce();
    return tokens?.access ?? null;
  }

  return {
    store, load, set, clear, getToken, refreshOnce,
    refreshToken: () => tokens?.refresh ?? null,
    setUser: async (user: Me) => { if (tokens) { tokens = { ...tokens, user }; store.set({ user }); await persist(); } },
  };
}

export type SessionManager = ReturnType<typeof createSessionManager>;
export const useSessionState = (m: SessionManager): SessionState => useStore(m.store);
