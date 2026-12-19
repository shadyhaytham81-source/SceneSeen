import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { ApiError, createClient, type Me } from "@sceneseen/api-client";
import { API } from "./config";
import { AT } from "./session";

/** Public data in server components. Short revalidation: an unpublished or revoked item disappears within seconds. */
export const publicApi = createClient({ baseUrl: `${API}/api/v1`, fetch: ((u: RequestInfo | URL, i?: RequestInit) => fetch(u, { ...i, next: { revalidate: 15 } } as RequestInit)) as typeof fetch });
/** Uncached, for pages that count a view. */
export const freshApi = createClient({ baseUrl: `${API}/api/v1`, fetch: ((u: RequestInfo | URL, i?: RequestInit) => fetch(u, { ...i, cache: "no-store" })) as typeof fetch });

/** Who is signed in, for rendering only; the API enforces permissions again on every call. An expired access cookie renders as null and the client refreshes it. */
export const getMe = cache(async (): Promise<Me | null> => {
  const t = (await cookies()).get(AT)?.value;
  if (!t) return null;
  try { return await createClient({ baseUrl: `${API}/api/v1`, getToken: () => t, fetch: ((u: RequestInfo | URL, i?: RequestInit) => fetch(u, { ...i, cache: "no-store" })) as typeof fetch }).me.get(); } catch { return null; }
});
export const orNull = async <T,>(p: Promise<T>): Promise<T | null> => p.catch((e) => { if (e instanceof ApiError && e.status === 404) return null; throw e; });

/** Brands the signed-in person may manage (their brand organisations; every brand for an admin). Rendering only: the API checks again. */
export const getMyBrandIds = cache(async (): Promise<Set<string>> => {
  const t = (await cookies()).get(AT)?.value;
  if (!t) return new Set();
  try { return new Set((await createClient({ baseUrl: `${API}/api/v1`, getToken: () => t, fetch: ((u: RequestInfo | URL, i?: RequestInit) => fetch(u, { ...i, cache: "no-store" })) as typeof fetch }).brand.list()).items.map((b) => b.id)); } catch { return new Set(); }
});
