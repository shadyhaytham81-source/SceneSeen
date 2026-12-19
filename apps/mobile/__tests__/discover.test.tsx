import { fireEvent, render, screen } from "@testing-library/react-native";
import { ApiError } from "@sceneseen/api-client";
import { DiscoverView } from "../src/features/results/DiscoverView";
import { ResultsView } from "../src/features/ResultsView";
import { discoverItems } from "../src/lib/discover";
import { regionAsObject, regionItem } from "../src/lib/region";
import { runScan } from "../src/lib/scanRun";
import type { Step } from "../src/lib/scanPhase";
import { exact, obj, product, scan, sceneWith } from "./fixtures";

jest.mock("../src/lib/upload", () => ({ toUpload: jest.fn(async () => new Blob(["jpeg"], { type: "image/jpeg" })) }));
jest.mock("../src/lib/normalise", () => ({ normaliseImage: jest.fn(async (uri: string) => ({ uri, width: 640, height: 360, changed: false })) }));

const sim = (id: string) => ({ label: "Similar" as const, similarity: 0.6, product: product(id, `Item ${id}`) });
const unknown = scan({
  outcome: "unknown", episode: null,
  detected_items: [
    { label: "bag", category: "bags", detection_confidence: 0.9, box: [0.1, 0.1, 0.4, 0.5], message: null, similar: [sim("a")] },
    { label: "glasses", category: "eyewear", detection_confidence: 0.8, box: [0.5, 0.2, 0.7, 0.4], message: null, similar: [] },
  ],
});

describe("unknown scene = Discover products from this scene", () => {
  it("heading, Scan again, per-object Similar, and no Exact anywhere", async () => {
    const onSelect = jest.fn(), onScanAgain = jest.fn();
    await render(<DiscoverView items={discoverItems(unknown)} scanId="scan1" selected="detected-0" onSelect={onSelect} onScanAgain={onScanAgain} onSelectArea={jest.fn()} />);
    expect(screen.getByRole("header", { name: "Discover products from this scene" })).toBeTruthy();
    expect(screen.getByText("Item a")).toBeTruthy();
    expect(screen.queryByText(/exact match|confirmed/i)).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Scan again" }));
    expect(onScanAgain).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Select an area" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "glasses" }));
    expect(onSelect).toHaveBeenCalledWith("detected-1");
  });
  it("an object without products says 'No close match yet' instead of failing", async () => {
    await render(<DiscoverView items={discoverItems(unknown)} scanId="scan1" selected="detected-1" onSelect={jest.fn()} />);
    expect(screen.getByTestId("no-close-match")).toBeTruthy();
    expect(screen.getByText("No close match yet")).toBeTruthy();
  });
  it("nothing detected is calm and still offers Select an area and Scan again", async () => {
    await render(<DiscoverView items={[]} scanId="s" onSelect={jest.fn()} onScanAgain={jest.fn()} onSelectArea={jest.fn()} />);
    expect(screen.getByTestId("nothing-found")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Select an area" })).toBeTruthy();
  });
  it("a selected area appears as 'Your selection' next to the detected items", async () => {
    const mine = regionItem({ label: "shirt", category: "tops", message: null, similar: [sim("z")] }, [0.2, 0.2, 0.6, 0.6], null, "Your selection", "region-1");
    await render(<ResultsView scan={unknown} extraItems={[mine]} selected="region-1" onRetake={jest.fn()} />);
    expect(screen.getByRole("radio", { name: "Your selection" })).toBeTruthy();
    expect(screen.getByText("Item z")).toBeTruthy();
  });
  it("on a known scene a selected area is a plain extra object: Similar only, never Exact", async () => {
    const mine = regionAsObject(regionItem({ label: "x", category: "tops", message: null, similar: [] }, [0.2, 0.2, 0.6, 0.6], null, "Your selection", "region-2"));
    const known = scan({ scene: sceneWith([obj("o1", { exact: exact(product("p1", "Real exact")) }), mine]) });
    await render(<ResultsView scan={known} selected="region-2" onSelectArea={jest.fn()} onRetake={jest.fn()} />);
    expect(screen.getByTestId("no-close-match")).toBeTruthy();
    expect(screen.queryByText("Real exact")).toBeNull();
    expect(screen.getByRole("button", { name: "Select an area" })).toBeTruthy();
  });
});

describe("runScan: a stale run never reaches the caller", () => {
  const client = (create: () => Promise<unknown>) => ({ scans: { create } }) as never;
  it("reports preparing -> uploading -> analysing and returns the scan with its request id", async () => {
    const steps: Step[] = [];
    const r = await runScan({ uri: "file:///a.jpg", source: "camera", requestId: "scanabcdef123456", onStep: (s) => steps.push(s), client: client(async () => scan({ id: "ok" })) });
    expect(steps).toEqual(["preparing", "uploading", "analysing"]);
    expect(r).toMatchObject({ requestId: "scanabcdef123456", scan: { id: "ok" } });
  });
  it("throws 'cancelled' when the run was replaced while the request was in flight", async () => {
    let current = true;
    const p = runScan({ uri: "file:///a.jpg", source: "upload", isCurrent: () => current, client: client(async () => { current = false; return scan({ id: "late" }); }) });
    await expect(p).rejects.toMatchObject({ status: 0, code: "cancelled" });
  });
  it("throws 'cancelled' when aborted before the upload part is built", async () => {
    const ac = new AbortController(); ac.abort();
    await expect(runScan({ uri: "file:///a.jpg", source: "upload", signal: ac.signal, client: client(async () => scan({})) })).rejects.toBeInstanceOf(ApiError);
  });
  it("a failure of the upload part is a file error, not a network error", async () => {
    const { toUpload } = jest.requireMock("../src/lib/upload") as { toUpload: jest.Mock };
    toUpload.mockRejectedValueOnce(new Error("File does not exist"));
    await expect(runScan({ uri: "file:///gone.jpg", source: "upload", client: client(async () => scan({})) })).rejects.toMatchObject({ name: "FileError" });
  });
});
