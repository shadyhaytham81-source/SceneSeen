import { useEffect } from "react";
import type { Label } from "@sceneseen/api-client";
import { api } from "./api";

const sent = new Set<string>();
/** Report that products were shown. One report per distinct set per context; failures are silent (analytics must never break the screen). */
export function useImpressions(ids: string[], ctx: { episode_id?: string; scene_id?: string; label?: Label } = {}) {
  const key = `${ctx.episode_id ?? ""}|${ctx.scene_id ?? ""}|${ctx.label ?? ""}|${[...ids].sort().join(",")}`;
  useEffect(() => {
    if (!ids.length || sent.has(key)) return;
    sent.add(key);
    void api.discover.impressions({ product_ids: ids.slice(0, 60), ...ctx, surface: "mobile" }).catch(() => sent.delete(key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
