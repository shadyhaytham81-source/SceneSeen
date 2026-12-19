import { describe, expect, it } from "vitest";
import type { Me, StudioEpisode } from "@sceneseen/api-client";
import { addBoundary, boundariesOf, cutsOf, hasBoundary, nearestCut, removeBoundary, toggleBoundary, at } from "./boundaries";
import { fitMax, linePath, nearestIndex, niceMax, ticks, xAt, yAt, type Box } from "./chart";
import { actionLabel, ctrLabel, explainJob, fillDays, fmtCtr, fmtSeconds, presetRange, rangeValid, relTime } from "./format";
import { adminNavFor, canDecide, canOpen, sectionsFor } from "./permissions";
import { shortcutFor, step } from "./shortcuts";
import { sceneLabel } from "./scenes";
import { bestAppearance, middleOf, overlayFor, type Appearance } from "./frame";
import { deltaOf, deltaPoints, markerFraction, previousRange, publishSentence, splitOf } from "./insight";

describe("boundaries", () => {
  const scenes = [{ start: 0 }, { start: 12.5 }, { start: 40 }];
  it("reads boundaries from scenes and cuts from shots", () => {
    expect(boundariesOf(scenes)).toEqual([12.5, 40]);
    expect(cutsOf([{ start: 0 }, { start: 5 }, { start: 9 }])).toEqual([5, 9]);
  });
  it("adds in order without duplicates and removes", () => {
    expect(addBoundary([12.5, 40], 20)).toEqual([12.5, 20, 40]);
    expect(addBoundary([12.5], 12.51)).toEqual([12.5]);
    expect(removeBoundary([12.5, 40], 40)).toEqual([12.5]);
    expect(toggleBoundary([12.5], 12.5)).toEqual([]);
    expect(toggleBoundary([], 3)).toEqual([3]);
    expect(hasBoundary([1], 2)).toBe(false);
  });
  it("finds the nearest cut and the item at a time", () => {
    expect(nearestCut([5, 9, 30], 8)).toBe(9);
    expect(nearestCut([], 8)).toBeNull();
    const l = [{ start: 0, end: 5 }, { start: 5, end: 9 }];
    expect(at(l, 5)).toBe(l[1]);
    expect(at(l, 99)).toBe(l[1]);
    expect(at([], 1)).toBeNull();
  });
});

describe("shortcuts", () => {
  it("maps keys", () => {
    expect(shortcutFor({ key: "j" })).toBe("next");
    expect(shortcutFor({ key: "K" })).toBe("prev");
    expect(shortcutFor({ key: "c" })).toBe("confirm");
    expect(shortcutFor({ key: "x" })).toBe("notCommercial");
    expect(shortcutFor({ key: "i" })).toBe("identify");
    expect(shortcutFor({ key: " " })).toBe("play");
    expect(shortcutFor({ key: "?" })).toBe("help");
    expect(shortcutFor({ key: "z" })).toBeNull();
  });
  it("stays out of the way", () => {
    expect(shortcutFor({ key: "c", tag: "INPUT" })).toBeNull();
    expect(shortcutFor({ key: "c", tag: "textarea" })).toBeNull();
    expect(shortcutFor({ key: "c", editable: true })).toBeNull();
    expect(shortcutFor({ key: "c", metaKey: true })).toBeNull();
    expect(shortcutFor({ key: "j", dialogOpen: true })).toBeNull();
    expect(shortcutFor({ key: " ", tag: "BUTTON" })).toBeNull();
    expect(shortcutFor({ key: "j", tag: "BUTTON" })).toBe("next");
  });
  it("steps within bounds", () => {
    expect(step(0, -1, 1)).toBe(-1);
    expect(step(3, -1, 1)).toBe(0);
    expect(step(3, -1, -1)).toBe(2);
    expect(step(3, 2, 1)).toBe(2);
    expect(step(3, 0, -1)).toBe(0);
  });
});

describe("chart scaling", () => {
  const c: Box = { w: 100, h: 100, l: 10, r: 10, t: 10, b: 10 };
  it("rounds the maximum to a readable value", () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(7)).toBe(10);
    expect(niceMax(120)).toBe(200);
    expect(niceMax(430)).toBe(500);
    expect(niceMax(1001)).toBe(2000);
    expect(ticks(100, 4)).toEqual([0, 25, 50, 75, 100]);
    expect(ticks(1, 4)).toEqual([0, 1]);
    expect(ticks(5, 4)).toEqual([0, 1, 2, 3, 4, 5]);
  });
  it("maps points into the plot", () => {
    expect(xAt(0, 5, c)).toBe(10);
    expect(xAt(4, 5, c)).toBe(90);
    expect(xAt(0, 1, c)).toBe(50);
    expect(yAt(0, 10, c)).toBe(90);
    expect(yAt(10, 10, c)).toBe(10);
    expect(yAt(99, 10, c)).toBe(10);
    expect(yAt(5, 0, c)).toBe(90);
    expect(linePath([0, 10], 10, c)).toBe("M10.0 90.0 L90.0 10.0");
    expect(nearestIndex(52, 5, c)).toBe(2);
    expect(nearestIndex(-50, 5, c)).toBe(0);
    expect(nearestIndex(500, 5, c)).toBe(4);
  });
});

describe("formatting", () => {
  it("shows a dash, never 0%, when click-through is unknown", () => {
    expect(fmtCtr(null)).toBe("–");
    expect(fmtCtr(undefined)).toBe("–");
    expect(fmtCtr(0)).toBe("0.00%");
    expect(fmtCtr(0.1234)).toBe("12.3%");
    expect(fmtCtr(0.0256)).toBe("2.56%");
  });
  it("formats time and ranges", () => {
    expect(fmtSeconds(9.2)).toBe("9 s");
    expect(fmtSeconds(83)).toBe("1 min 23 s");
    expect(fmtSeconds(null)).toBe("–");
    expect(presetRange(7, new Date(2026, 10, 30))).toEqual({ start: "2026-11-24", end: "2026-11-30" });
    expect(rangeValid("2026-01-02", "2026-01-01")).toBe(false);
    expect(rangeValid("2026-01-01", "2026-01-01")).toBe(true);
    expect(rangeValid("", "2026-01-01")).toBe(false);
  });
  it("fills missing days with zero", () => {
    const out = fillDays("2026-02-27", "2026-03-02", [{ date: "2026-02-28", n: 4 }], (date) => ({ date, n: 0 }));
    expect(out.map((r) => `${r.date}:${r.n}`)).toEqual(["2026-02-27:0", "2026-02-28:4", "2026-03-01:0", "2026-03-02:0"]);
  });
  it("explains failed jobs in plain words", () => {
    const j = { id: "1", kind: "analyse_episode", status: "failed", stage: "x", progress: 0, attempts: 1, error: "ffmpeg could not decode", result: {}, cancel_requested: false, created_at: "", finished_at: null, episode_id: null, brand_id: null } as const;
    expect(explainJob({ ...j })).toMatch(/video could not be read/);
    expect(explainJob({ ...j, status: "done" })).toBeNull();
    expect(explainJob({ ...j, error: null })).toMatch(/stopped unexpectedly/);
  });
});

describe("permissions", () => {
  const me = (role: Me["role"], organizations: Me["organizations"] = []): Me => ({ id: "u1", email: "a@b.c", name: "A", role, locale: "en", organizations });
  const org = (kind: "brand" | "production", status: "approved" | "pending" = "approved") => ({ id: "o", name: "O", kind, status, role: "owner" as const });
  it("opens only the right workspaces", () => {
    expect(sectionsFor(me("viewer"))).toEqual([]);
    expect(sectionsFor(me("viewer", [org("production")]))).toEqual(["studio"]);
    expect(sectionsFor(me("viewer", [org("brand", "pending")]))).toEqual([]);
    expect(sectionsFor(me("verifier"))).toEqual(["admin"]);
    expect(sectionsFor(me("admin"))).toEqual(["studio", "brand", "admin"]);
    expect(canOpen(me("verifier"), "studio")).toBe(false);
  });
  it("verifiers see only verification", () => {
    expect(adminNavFor(me("verifier")).map((n) => n.id)).toEqual(["verification"]);
    expect(adminNavFor(me("admin")).length).toBeGreaterThan(5);
  });
  const ep = (o: Partial<Pick<StudioEpisode, "can_edit" | "can_verify" | "can_approve">>) => ({ can_edit: false, can_verify: false, can_approve: false, ...o });
  it("gates identification decisions", () => {
    const own = { status: "pending" as const, submitted_by: "u1" };
    const other = { status: "pending" as const, submitted_by: "u2" };
    expect(canDecide(ep({ can_approve: true, can_verify: true }), me("verifier"), own, "approve")).toBe(false);
    expect(canDecide(ep({ can_approve: true, can_verify: true }), me("admin"), own, "approve")).toBe(true);
    expect(canDecide(ep({ can_approve: true }), me("verifier"), other, "approve")).toBe(true);
    expect(canDecide(ep({ can_verify: true }), me("viewer"), other, "approve")).toBe(false);
    expect(canDecide(ep({ can_verify: true }), me("viewer"), own, "withdraw")).toBe(true);
    expect(canDecide(ep({ can_verify: true }), me("viewer"), other, "withdraw")).toBe(false);
    expect(canDecide(ep({ can_approve: true }), me("verifier"), { status: "approved", submitted_by: "u2" }, "revoke")).toBe(true);
    expect(canDecide(ep({ can_approve: true }), me("verifier"), { status: "rejected", submitted_by: "u2" }, "revoke")).toBe(false);
    expect(canDecide(ep({ can_verify: true }), me("viewer"), { status: "approved", submitted_by: "u2" }, "dispute")).toBe(true);
    expect(canDecide(ep({}), me("viewer"), { status: "approved", submitted_by: "u2" }, "dispute")).toBe(false);
  });
});

describe("report insight rules", () => {
  const z = { impression: 0, product_view: 0, store_click: 0, save: 0, scan: 0, qr_scan: 0, click_through_rate: null };
  it("shows a change only against a real previous value", () => {
    expect(deltaOf(150, 100)).toEqual({ dir: "up", pct: 50 });
    expect(deltaOf(50, 100)).toEqual({ dir: "down", pct: 50 });
    expect(deltaOf(10, 0)).toBeNull();
    expect(deltaOf(10, null)).toBeNull();
    expect(deltaOf(10, 10)).toBeNull();
    expect(deltaPoints(0.2, 0.18)).toEqual({ dir: "up", pct: 2 });
    expect(deltaPoints(0.2, 0)).toBeNull();
  });
  it("takes the previous period of the same length", () => {
    expect(previousRange("2026-11-24", "2026-11-30")).toEqual({ start: "2026-11-17", end: "2026-11-23" });
    expect(previousRange("2026-03-01", "2026-03-01")).toEqual({ start: "2026-02-28", end: "2026-02-28" });
  });
  it("splits exact and similar, or says nothing", () => {
    expect(splitOf(z, z)).toBeNull();
    expect(splitOf({ ...z, store_click: 3 }, { ...z, store_click: 1 })).toEqual({ exact: 3, similar: 1, exactPct: 75, basis: "store clicks" });
    expect(splitOf({ ...z, impression: 1 }, { ...z, impression: 3 })?.basis).toBe("impressions");
  });
  it("places markers on the day axis", () => {
    const days = ["2026-01-01", "2026-01-02", "2026-01-03"].map((date) => ({ date }));
    expect(markerFraction("2026-01-02T10:00:00Z", days)).toBe(0.5);
    expect(markerFraction("2025-12-30", days)).toBeNull();
    expect(markerFraction("2026-01-01", [{ date: "2026-01-01" }])).toBe(0.5);
  });
});

describe("overlay truth", () => {
  const a = (id: string, start: number, end: number, observed: boolean): Appearance => ({ id, shot_id: id, start, end, observed, box: [0.1, 0.2, 0.5, 0.6] });
  const list = [a("x", 0, 4, false), a("y", 10, 14, true)];
  it("draws only paused, settled and inside the shot", () => {
    expect(overlayFor(list, { paused: true, seeking: false, t: 12 })).toEqual({ kind: "box", box: [0.1, 0.2, 0.5, 0.6], occurrence: "y" });
    expect(overlayFor(list, { paused: false, seeking: false, t: 12 })).toBeNull();
    expect(overlayFor(list, { paused: true, seeking: true, t: 12 })).toBeNull();
    expect(overlayFor(list, { paused: true, seeking: false, t: 7 })).toBeNull();
    expect(overlayFor(list, { paused: true, seeking: false, t: 14.5 })).toBeNull();
  });
  it("never draws a box for an unobserved appearance", () => {
    expect(overlayFor(list, { paused: true, seeking: false, t: 2 })).toEqual({ kind: "repeat", occurrence: "x" });
  });
  it("seeks to the middle of the best observed appearance", () => {
    expect(bestAppearance(list)?.id).toBe("y");
    expect(bestAppearance([a("p", 5, 9, false), a("q", 1, 2, false)])?.id).toBe("q");
    expect(bestAppearance([])).toBeNull();
    expect(middleOf(list[1])).toBe(12);
  });
});

describe("fitMax", () => {
  it("hugs the data", () => {
    expect(fitMax(0)).toBe(1);
    expect(fitMax(3)).toBe(3);
    expect(fitMax(130)).toBe(150);
    expect(fitMax(40)).toBe(40);
    expect(fitMax(41)).toBe(50);
    expect(fitMax(1001)).toBe(1200);
  });
});

describe("click-through wording", () => {
  it("never shows a misleading 0%", () => {
    expect(ctrLabel({ click_through_rate: null, store_click: 0, impression: 0 })).toBe("–");
    expect(ctrLabel({ click_through_rate: 0, store_click: 0, impression: 40 })).toBe("No clicks yet");
    expect(ctrLabel({ click_through_rate: 0.192, store_click: 10, impression: 52 })).toBe("19.2%");
  });
});
describe("readable audit", () => {
  it("names actions in plain words", () => {
    expect(actionLabel("placement.approve")).toBe("Placement approved");
    expect(actionLabel("user.role_change")).toBe("User role change");
    expect(actionLabel("login")).toBe("Login");
  });
  it("says how long ago", () => {
    const now = new Date("2026-12-01T12:00:00Z");
    expect(relTime("2026-12-01T11:59:50Z", now)).toBe("just now");
    expect(relTime("2026-12-01T11:55:00Z", now)).toBe("5 min ago");
    expect(relTime("2026-12-01T09:00:00Z", now)).toBe("3 h ago");
    expect(relTime("2026-11-29T12:00:00Z", now)).toBe("2 d ago");
    expect(relTime(null, now)).toBe("–");
  });
});

describe("scene names", () => {
  const sc = { id: "a", number: 2, title: "", start: 10, end: 20 };
  it("uses the title, else the first object, else the number", () => {
    expect(sceneLabel({ ...sc, title: "Rooftop" }, [])).toBe("Scene 2 · Rooftop");
    expect(sceneLabel(sc, [{ label: "Sunglasses", first_seen: 15 }, { label: "Black jacket", first_seen: 11 }, { label: "Car", first_seen: 25 }])).toBe("Scene 2 · Black jacket");
    expect(sceneLabel(sc, [{ label: "Car", first_seen: 25 }])).toBe("Scene 2");
  });
});

describe("publish sentence", () => {
  it("states the real numbers", () => {
    expect(publishSentence({ exact: 6, brand_only: 0, waiting_for_approval: 0, generic: 10, scenes: 6 })).toBe("6 Exact products go live; 10 objects have no match and stay hidden or show Similar only.");
    expect(publishSentence({ exact: 1, brand_only: 2, waiting_for_approval: 1, generic: 0, scenes: 1 })).toBe("1 Exact product goes live; 2 objects show the brand only; 1 waits for a verifier and is left out.");
    expect(publishSentence({ exact: 0, brand_only: 0, waiting_for_approval: 0, generic: 0, scenes: 0 })).toBe("No Exact product goes live yet.");
  });
});
