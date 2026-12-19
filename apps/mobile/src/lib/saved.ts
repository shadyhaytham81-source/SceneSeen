import { useCallback } from "react";
import type { Label, Product } from "@sceneseen/api-client";
import { api, useSession } from "./api";
import { mutate, useQuery, invalidate } from "./cache";
import { success } from "./haptics";

/** Ids of saved products. Guests have none (saving needs an account). */
export function useSaved() {
  const { user } = useSession();
  const q = useQuery(user ? `saved:${user.id}` : null, () => api.me.saved({ limit: 100 }), { staleMs: 20_000 });
  const key = user ? `saved:${user.id}` : null;
  const ids = new Set(q.data?.items.map((p) => p.id) ?? []);
  const toggle = useCallback(async (p: Product, o: { label?: Label } = {}) => {
    if (!key) return;
    const was = ids.has(p.id);
    mutate<{ items: Product[]; total: number }>(key, (d) => ({ total: (d?.total ?? 0) + (was ? -1 : 1), items: was ? (d?.items ?? []).filter((x) => x.id !== p.id) : [p, ...(d?.items ?? [])] }));
    try {
      if (was) await api.me.unsave(p.id); else { await api.me.save(p.id, { surface: "mobile", label: o.label }); success(); }
    } catch (e) {
      mutate<{ items: Product[]; total: number }>(key, (d) => ({ total: (d?.total ?? 0) + (was ? 1 : -1), items: was ? [p, ...(d?.items ?? [])] : (d?.items ?? []).filter((x) => x.id !== p.id) }));
      throw e;
    } finally { invalidate("saved:"); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, q.data]);
  return { signedIn: !!user, ids, toggle, query: q };
}
