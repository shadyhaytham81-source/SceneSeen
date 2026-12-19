"use client";
import { useEffect, useState } from "react";
/** The current time, refreshed every second while `on`. */
export function useNow(on: boolean): number {
  const [n, setN] = useState(() => Date.now());
  useEffect(() => { if (!on) return; const t = setInterval(() => setN(Date.now()), 1000); return () => clearInterval(t); }, [on]);
  return n;
}
