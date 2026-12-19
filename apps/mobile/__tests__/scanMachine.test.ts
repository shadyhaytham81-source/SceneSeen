import type { Scan } from "@sceneseen/api-client";
import { initialMachine, isCurrent, isPending, paneFor, transition, type Action, type Machine } from "../src/lib/scanPhase";
import { scan } from "./fixtures";

const run = (m: Machine, ...a: Action[]) => a.reduce(transition, m);
const start = (m: Machine = initialMachine, uri = "file:///a.jpg") => transition(m, { type: "start", uri, source: "camera" });
const failure = (m: Machine, over: Partial<Extract<Action, { type: "fail" }>> = {}) =>
  transition(m, { type: "fail", run: m.run, uri: "file:///a.jpg", source: "camera", status: 0, message: "x", errorKind: "network", ...over });

describe("scanner state machine", () => {
  it("camera-ready -> capturing -> preparing -> uploading -> analysing -> result", () => {
    let m = run(initialMachine, { type: "capture" });
    expect(m.phase).toEqual({ kind: "live", capturing: true });
    m = start(m);
    expect(m.phase).toMatchObject({ kind: "searching", step: "preparing" });
    expect(m.run).toBe(1);
    m = run(m, { type: "step", run: 1, step: "uploading" });
    expect(m.phase).toMatchObject({ step: "uploading" });
    m = run(m, { type: "step", run: 1, step: "analysing" });
    expect(m.phase).toMatchObject({ step: "analysing" });
    const s = scan({ outcome: "recognised" });
    m = run(m, { type: "done", run: 1, uri: "file:///n.jpg", scan: s });
    expect(m.phase).toEqual({ kind: "result", uri: "file:///n.jpg", scan: s });
  });

  it("a step never goes backwards and a second capture while capturing is ignored", () => {
    let m = run(initialMachine, { type: "capture" });
    expect(transition(m, { type: "capture" })).toBe(m);
    m = start(m);
    m = run(m, { type: "step", run: 1, step: "analysing" });
    expect(transition(m, { type: "step", run: 1, step: "uploading" })).toBe(m);
  });

  it("an answer of an older run never overwrites a newer scan (stale response)", () => {
    const first = start();                                            // run 1
    const cancelled = transition(first, { type: "cancel" });          // viewer pressed Cancel: run 2, live
    const second = start(cancelled, "file:///b.jpg");                 // run 3
    const late = transition(second, { type: "done", run: 1, uri: "u", scan: scan({ id: "old" }) });
    expect(late).toBe(second);
    expect(transition(second, { type: "fail", run: 1, uri: "u", source: "camera", status: 0, message: "x" })).toBe(second);
    expect(transition(second, { type: "step", run: 1, step: "uploading" })).toBe(second);
    expect(isCurrent(second, 1)).toBe(false);
    expect(isCurrent(second, 3)).toBe(true);
  });

  it("an answer that arrives after the scan failed or finished is dropped", () => {
    const failed = failure(start());
    expect(failed.phase.kind).toBe("failed");
    expect(transition(failed, { type: "done", run: 1, uri: "u", scan: scan({}) })).toBe(failed);
    const done = run(start(), { type: "done", run: 1, uri: "u", scan: scan({}) });
    expect(transition(done, { type: "fail", run: 1, uri: "u", source: "camera", status: 0, message: "x" })).toBe(done);
  });

  it.each(["network", "auth", "invalidImage", "timeout", "unavailable"] as const)("failure kind %s keeps its kind and offers the way back", (kind) => {
    const f = failure(start(), { errorKind: kind, status: 401, title: "T" });
    expect(f.phase).toMatchObject({ kind: "failed", errorKind: kind, title: "T" });
    expect(transition(f, { type: "cancel" }).phase).toEqual({ kind: "live" });                 // Scan again
    expect(transition(f, { type: "start", uri: "file:///a.jpg", source: "camera" }).phase.kind).toBe("searching");   // Retry
  });

  it("cancel from every state returns to the live camera and invalidates what is in flight", () => {
    const states: Machine[] = [initialMachine, run(initialMachine, { type: "capture" }), start(), failure(start()), run(start(), { type: "done", run: 1, uri: "u", scan: scan({}) })];
    for (const m of states) {
      const c = transition(m, { type: "cancel" });
      expect(c.phase).toEqual({ kind: "live" });
      expect(c.run).toBeGreaterThan(m.run);
    }
  });

  it("navigating away drops a pending scan but keeps a shown result and a failure", () => {
    const pending = start();
    const left = transition(pending, { type: "leave" });
    expect(left.phase).toEqual({ kind: "live" });
    expect(isCurrent(left, 1)).toBe(false);
    const result = run(start(), { type: "done", run: 1, uri: "u", scan: scan({}) });
    expect(transition(result, { type: "leave" })).toBe(result);
    const failed = failure(start());
    expect(transition(failed, { type: "leave" })).toBe(failed);
    expect(transition(run(initialMachine, { type: "capture" }), { type: "leave" }).phase).toEqual({ kind: "live" });
  });

  it("the background releases a half-taken shutter but lets a request finish", () => {
    expect(transition(run(initialMachine, { type: "capture" }), { type: "background" }).phase).toEqual({ kind: "live" });
    const pending = start();
    expect(transition(pending, { type: "background" })).toBe(pending);
  });

  it("a shutter that ended without a photo is released", () => {
    const m = run(initialMachine, { type: "capture" }, { type: "captureEnd" });
    expect(m.phase).toEqual({ kind: "live" });
    expect(transition(m, { type: "captureEnd" })).toBe(m);
  });

  it("a scan in progress or a shown result is never silently replaced by a new start", () => {
    const pending = start();
    expect(transition(pending, { type: "start", uri: "u2", source: "upload" })).toBe(pending);
    const result = run(start(), { type: "done", run: 1, uri: "u", scan: scan({}) });
    expect(transition(result, { type: "start", uri: "u2", source: "upload" })).toBe(result);
  });

  it("choosing a candidate applies only to the result that is still on screen", () => {
    const amb = scan({ id: "a", outcome: "ambiguous" });
    const m = run(start(), { type: "done", run: 1, uri: "u", scan: amb });
    const next: Scan = { ...amb, outcome: "manual" };
    expect(transition(m, { type: "chosen", scan: next }).phase).toMatchObject({ kind: "result", scan: { outcome: "manual" } });
    const other = run(transition(m, { type: "cancel" }), { type: "start", uri: "u3", source: "camera" }, { type: "done", run: 3, uri: "u3", scan: scan({ id: "b" }) });
    expect(transition(other, { type: "chosen", scan: next })).toBe(other);
  });

  it("only a pending scan shows the gold sweep; an unknown scene with discovered items is not a failure", () => {
    expect(isPending(start().phase)).toBe(true);
    const unknown = run(start(), { type: "done", run: 1, uri: "u", scan: scan({ outcome: "unknown" }) }).phase;
    expect(paneFor(unknown)).toBe("unknown");
    expect(paneFor(unknown, { discovered: true })).toBe("viewfinder");
    expect(paneFor(unknown, { discovered: true, hasBox: true })).toBe("found");
    expect(paneFor(failure(start()).phase)).toBe("unknown");
  });
});
