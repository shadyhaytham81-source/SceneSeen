import { useEffect, useMemo } from "react";
import { createExposure, track } from "./events";

/** One exposure tracker per mounted results view: timers stop on unmount, and each item reports at most once. */
export function useExposure(resetKey: string) {
  const ex = useMemo(() => createExposure({
    fire: (_id, payload, ms) => track({ type: "impression", ...payload, visible_ratio: 0.5, visible_ms: ms }),
  }), []);
  useEffect(() => { ex.reset(); return () => ex.reset(); }, [ex, resetKey]);
  return ex;
}
