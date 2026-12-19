import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ScanCandidate } from "@sceneseen/api-client";
import { ResultsView } from "../src/features/ResultsView";
import { sectionsFromObjects } from "../src/lib/sections";
import { exact, obj, product, scan, sceneWith } from "./fixtures";

const noExact = () => { expect(screen.queryAllByText("Exact match")).toHaveLength(0); expect(screen.queryByText(/Confirmed by the/)).toBeNull(); };

describe("scan results outcomes", () => {
  it("recognised with an exact item: gold Exact card with the real source; Similar in its own row", async () => {
    const s = scan({ scene: sceneWith([obj("o1", { exact: exact(product("p1", "Round frames")), similar: [{ label: "Similar", similarity: 0.71, product: product("p2", "Look-alike frames") }] })]) });
    await render(<ResultsView scan={s} />);
    expect(screen.getAllByText("Exact match")).toHaveLength(1);
    expect(screen.getByText("Confirmed by the stylist")).toBeTruthy();
    expect(screen.getByText("Round frames")).toBeTruthy();
    expect(screen.getByText("Similar alternatives")).toBeTruthy();
    expect(screen.getByText("Look-alike frames")).toBeTruthy();
    expect(screen.getByText("Not the same item. Similar items are clearly marked.")).toBeTruthy();
    expect(screen.queryByText(/71|0\.71|%/)).toBeNull(); // never a similarity number
  });

  it("Exact is NEVER shown without an exact record: similar-only object has no Exact card", async () => {
    const s = scan({ scene: sceneWith([obj("o1", { exact: null, similar: [{ label: "Similar", similarity: 0.9, product: product("p2", "Look-alike") }] })]) });
    await render(<ResultsView scan={s} />);
    noExact();
    expect(screen.getByText("Look-alike")).toBeTruthy();
  });

  it("only the selected object shows its full Exact card; the others are crops in the selector", async () => {
    const s = scan({ scene: sceneWith([obj("o1", { label: "glasses", exact: exact(product("p1", "Round frames")) }), obj("o2", { label: "bag", exact: exact(product("p9", "Leather bag")) })]) });
    await render(<ResultsView scan={s} selected="o2" />);
    expect(screen.getByText("Leather bag")).toBeTruthy();
    expect(screen.queryByText("Round frames")).toBeNull();
    expect(screen.getAllByTestId("exact-card")).toHaveLength(1);
    expect(screen.getByRole("radio", { name: "glasses" })).toBeTruthy();
  });

  it("a product that is exact is not repeated under Similar", async () => {
    const p = product("p1");
    const sec = sectionsFromObjects([obj("o1", { exact: exact(p), similar: [{ label: "Similar", similarity: 0.5, product: p }, { label: "Similar", similarity: 0.4, product: product("p9") }] })]);
    expect(sec.exact).toHaveLength(1);
    expect(sec.similar.map((x) => x.id)).toEqual(["p9"]);
  });

  it("unknown is a discovery, not a failure: heading, products from the photo only under Similar, Scan again first", async () => {
    const onPick = jest.fn();
    const s = scan({ outcome: "unknown", episode: null, detected_items: [{ label: "bag", category: "bags", detection_confidence: 0.9, box: [0, 0, 1, 1], message: null, similar: [{ label: "Similar", similarity: 0.6, product: product("p3", "Blue bag") }] }] });
    await render(<ResultsView scan={s} onPick={onPick} onRetake={jest.fn()} />);
    expect(screen.getByRole("header", { name: "Discover products from this scene" })).toBeTruthy();
    expect(screen.queryByText("Scene not recognised")).toBeNull();
    expect(screen.getByRole("button", { name: "Scan again" })).toBeTruthy();
    noExact();
    expect(screen.getByText("Blue bag")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Pick the show myself" }));
    expect(onPick).toHaveBeenCalled();
  });

  it("ambiguous lists candidates (no score) and reports the choice", async () => {
    const cand: ScanCandidate = { show_id: "s1", show_title: "Tears of Steel", episode_id: "e1", season: 1, episode: 2, scene_id: "sc1", scene_number: 3, time: 65, visual_similarity: 0.83, matched_points: 40 };
    const onChoose = jest.fn();
    await render(<ResultsView scan={scan({ outcome: "ambiguous", episode: null, candidates: [cand] })} onChoose={onChoose} />);
    expect(screen.getByText("Which one is it?")).toBeTruthy();
    expect(screen.queryByText(/0\.83|83/)).toBeNull();
    noExact();
    await fireEvent.press(screen.getByRole("button", { name: /Tears of Steel/ }));
    expect(onChoose).toHaveBeenCalledWith(cand);
  });

  it("manual shows the picked episode and, with no scene, an honest empty state", async () => {
    await render(<ResultsView scan={scan({ outcome: "manual" })} />);
    expect(screen.getByText(/Your pick/)).toBeTruthy();
    expect(screen.getByText("No items are confirmed for this scene yet.")).toBeTruthy();
    noExact();
  });

  it("a confirmed brand without a confirmed item is a neutral card, never Exact", async () => {
    const known = { label: "Brand confirmed" as const, brand: "Demo Atelier", brand_id: "b1", verified_by: "stylist" as const, verified_at: null };
    await render(<ResultsView scan={scan({ scene: sceneWith([obj("o1", { brand_known: known })]) })} />);
    noExact();
    expect(screen.getByText("Demo Atelier")).toBeTruthy();
    expect(screen.getByText(/Brand confirmed/)).toBeTruthy();
  });

  it("an object nobody confirmed and with no look-alikes says so and keeps a next step", async () => {
    await render(<ResultsView scan={scan({ scene: sceneWith([obj("o1")]) })} />);
    noExact();
    expect(screen.getByText("No confirmed match for this item")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open the scene" }) ).toBeTruthy();
  });
});
