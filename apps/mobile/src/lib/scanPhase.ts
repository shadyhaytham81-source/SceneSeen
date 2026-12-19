import type { PaneState } from "@sceneseen/design-tokens/panes";
import type { Scan } from "@sceneseen/api-client";
import type { ScanErrorKind } from "./scanErrors";

/**
 * The scanner is a small state machine; the panes and the copy derive from it, so decoration can never outlive the request.
 *
 *   live (camera ready; `capturing` while the shutter is being taken)
 *     -> searching: preparing (resize) -> uploading (request in flight, the server analyses) -> analysing (answer received, building the results)
 *     -> result (recognised / manual / ambiguous / unknown with or without discovered items)
 *     -> failed (network, auth, invalid image, timeout, model failure ...)
 *   cancel, retake and "Scan again" always lead back to live. Leaving the screen cancels whatever is pending.
 */
export type Step = "preparing" | "uploading" | "analysing";
export type Source = "camera" | "upload";
export type Phase =
  | { kind: "live"; capturing?: boolean }
  | { kind: "searching"; uri: string; source: Source; step?: Step }
  | { kind: "result"; uri: string; scan: Scan }
  | { kind: "failed"; uri: string; source: Source; status: number; message: string; title?: string; errorKind?: ScanErrorKind };

/** Pane state for a phase. `searching` (the gold sweep) exists only while the request is pending. An unknown scene that still gave products is a discovery, not a failure. */
export function paneFor(p: Phase, opts: { hasBox?: boolean; discovered?: boolean } = {}): PaneState {
  switch (p.kind) {
    case "live": return "viewfinder";
    case "searching": return "searching";
    case "failed": return "unknown";
    case "result":
      if (p.scan.outcome === "recognised" || p.scan.outcome === "manual") return opts.hasBox ? "found" : "viewfinder";
      if (opts.discovered) return opts.hasBox ? "found" : "viewfinder";
      return "unknown";
  }
}
export const isPending = (p: Phase) => p.kind === "searching";

/** What the progress line says for each step. */
export const STEP_ORDER: Record<Step, number> = { preparing: 0, uploading: 1, analysing: 2 };

/** The machine: the phase plus the run counter. Every async answer carries the run it belongs to; an answer of an older run is dropped. */
export interface Machine { run: number; phase: Phase }
export const initialMachine: Machine = { run: 0, phase: { kind: "live" } };

export type Action =
  | { type: "capture" }                                   // shutter pressed
  | { type: "captureEnd" }                                // the shutter finished without a photo (camera error, timeout, discarded)
  | { type: "start"; uri: string; source: Source }       // a photo exists: begin a scan (new run)
  | { type: "step"; run: number; step: Step }
  | { type: "done"; run: number; uri: string; scan: Scan }
  | { type: "fail"; run: number; uri: string; source: Source; status: number; message: string; title?: string; errorKind?: ScanErrorKind }
  | { type: "chosen"; scan: Scan }                        // the viewer picked a candidate scene; applies only to the result still on screen
  | { type: "cancel" }                                    // Cancel, Scan again, Return to camera: back to live, whatever is pending is dropped
  | { type: "leave" }                                     // navigated away or unmounted: pending work is dropped, a shown result stays
  | { type: "background" };                               // the app went to the background: a half-taken shutter is released, a request keeps going

export function transition(m: Machine, a: Action): Machine {
  const p = m.phase;
  switch (a.type) {
    case "capture":
      return p.kind === "live" && !p.capturing ? { ...m, phase: { kind: "live", capturing: true } } : m;
    case "captureEnd":
      return p.kind === "live" && p.capturing ? { ...m, phase: { kind: "live" } } : m;
    case "start":
      // Only from the camera or from a failure (Retry). A scan in progress or a shown result is never silently replaced.
      return p.kind === "live" || p.kind === "failed" ? { run: m.run + 1, phase: { kind: "searching", uri: a.uri, source: a.source, step: "preparing" } } : m;
    case "step":
      return a.run === m.run && p.kind === "searching" && STEP_ORDER[a.step] > STEP_ORDER[p.step ?? "preparing"] ? { ...m, phase: { ...p, step: a.step } } : m;
    case "done":
      return a.run === m.run && p.kind === "searching" ? { ...m, phase: { kind: "result", uri: a.uri, scan: a.scan } } : m;
    case "fail":
      return a.run === m.run && p.kind === "searching"
        ? { ...m, phase: { kind: "failed", uri: a.uri, source: a.source, status: a.status, message: a.message, title: a.title, errorKind: a.errorKind } } : m;
    case "chosen":
      return p.kind === "result" && p.scan.id === a.scan.id ? { ...m, phase: { kind: "result", uri: p.uri, scan: a.scan } } : m;
    case "cancel":
      return { run: m.run + 1, phase: { kind: "live" } };
    case "leave":
      if (p.kind === "searching") return { run: m.run + 1, phase: { kind: "live" } };
      return p.kind === "live" && p.capturing ? { ...m, phase: { kind: "live" } } : m;
    case "background":
      return p.kind === "live" && p.capturing ? { ...m, phase: { kind: "live" } } : m;
  }
}
/** True while `run` is the scan that is still wanted. Awaited work checks this after every await. */
export const isCurrent = (m: Machine, run: number) => m.run === run && m.phase.kind === "searching";
