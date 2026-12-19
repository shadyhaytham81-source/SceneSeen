"use client";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import type { Me } from "@sceneseen/api-client";
import { errMsg } from "./format";

const MeCtx = createContext<Me | null>(null);
export const MeProvider = ({ me, children }: { me: Me; children: ReactNode }) => <MeCtx.Provider value={me}>{children}</MeCtx.Provider>;
export function useMe(): Me {
  const m = useContext(MeCtx);
  if (!m) throw new Error("useMe outside MeProvider");
  return m;
}

export interface ToastItem { id: number; text: string; kind: "ok" | "error" }
interface ToastApi { ok: (t: string) => void; error: (e: unknown) => void }
const ToastCtx = createContext<ToastApi | null>(null);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const n = useRef(0);
  const push = useCallback((text: string, kind: ToastItem["kind"]) => {
    const id = ++n.current;
    setItems((x) => [...x.slice(-3), { id, text, kind }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), kind === "error" ? 9000 : 4500);
  }, []);
  const api = useMemo<ToastApi>(() => ({ ok: (t) => push(t, "ok"), error: (e) => push(errMsg(e), "error") }), [push]);
  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] grid justify-items-center gap-2 px-4">
        <div role="status" aria-live="polite" className="grid gap-2">{items.filter((i) => i.kind === "ok").map((i) => <p key={i.id} className="pointer-events-auto rounded-full border border-hair bg-raised px-5 py-2.5 text-sm text-text shadow-lg">{i.text}</p>)}</div>
        <div role="alert" className="grid gap-2">{items.filter((i) => i.kind === "error").map((i) => <p key={i.id} className="pointer-events-auto max-w-prose rounded-[20px] border border-stop bg-surface px-5 py-3 text-sm text-text shadow-lg">{i.text}</p>)}</div>
      </div>
    </ToastCtx.Provider>
  );
}
export function useToast(): ToastApi {
  const t = useContext(ToastCtx);
  if (!t) throw new Error("useToast outside ToastProvider");
  return t;
}

/** Run a mutation: tracks busy, toasts success or the API's own message. Returns undefined on failure only:
 *  a call with no response body (204, e.g. revoke or delete) returns true, so `if (await run(...)) refresh()` refreshes after it too. */
export function useRun() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async <T,>(fn: () => Promise<T>, ok?: string): Promise<(T extends void ? true : T) | undefined> => {
    setBusy(true);
    try { const r = await fn(); if (ok) toast.ok(ok); return (r === undefined ? true : r) as T extends void ? true : T; } catch (e) { toast.error(e); return undefined; } finally { setBusy(false); }
  }, [toast]);
  return { busy, run };
}
