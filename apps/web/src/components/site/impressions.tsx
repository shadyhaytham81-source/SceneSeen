"use client";
import { useEffect, useRef, type ReactNode } from "react";
import type { ID, Label } from "@sceneseen/api-client";
import { api } from "@/lib/api";

const sent = new Set<string>();
/** Reports "these products were seen" once per group: at least half of it visible for one second (the same rule as the app and the
 *  backend). A quick scroll past does not count. Counts only; no person is identified. */
export function Impressions({ ids, label, episodeId, sceneId, children, className }: { ids: ID[]; label?: Label; episodeId?: ID; sceneId?: ID; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const key = [label, episodeId, sceneId, ...ids].join("|");
  useEffect(() => {
    const el = ref.current;
    if (!el || !ids.length || sent.has(key) || typeof IntersectionObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const reset = () => { if (timer) clearTimeout(timer); timer = null; };
    const io = new IntersectionObserver((entries) => {
      const visible = entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.5);
      if (document.hidden || !visible) { if (timer) clearTimeout(timer); timer = null; return; }
      if (timer) return;
      timer = setTimeout(() => {
        if (document.hidden || sent.has(key)) return;
        io.disconnect();
        sent.add(key);
        void api.discover.impressions({ product_ids: ids.slice(0, 60), episode_id: episodeId, scene_id: sceneId, label, surface: "web" }).catch(() => sent.delete(key));
      }, 1000);
    }, { threshold: [0, 0.5, 1] });
    const resume = () => { reset(); io.disconnect(); if (!document.hidden) io.observe(el); };
    document.addEventListener("visibilitychange", resume);
    io.observe(el);
    return () => { document.removeEventListener("visibilitychange", resume); io.disconnect(); if (timer) clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return <div ref={ref} className={className}>{children}</div>;
}
