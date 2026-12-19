import { ApiError, createClient, storeLink, type Label } from "@sceneseen/api-client";
import { API_BASE, API_ORIGIN } from "../config";
import { secureKV } from "./storage";
import { createSessionManager, useSessionState } from "./session";

/** Refresh goes through a client with no onUnauthorized hook, so it cannot recurse. */
const bare = createClient({ baseUrl: API_BASE });
export const session = createSessionManager({ kv: secureKV, refresh: (t) => bare.auth.refresh(t) });
export const api = createClient({ baseUrl: API_BASE, getToken: session.getToken, onUnauthorized: session.refreshOnce });

export const useSession = () => useSessionState(session);

export const shopLink = (productId: string, o: { episode?: string; label?: Label } = {}) => storeLink(API_ORIGIN, productId, { ...o, surface: "mobile" });

export const isNetworkError = (e: unknown) => e instanceof ApiError && e.status === 0;
export const errorMessage = (e: unknown): string => (e instanceof ApiError || e instanceof Error ? e.message : "Something went wrong. Please try again.");
