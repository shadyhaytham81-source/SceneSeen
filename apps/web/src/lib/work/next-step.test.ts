import { describe, expect, it } from "vitest";
import { needsYou, productState, uploadStep } from "./next-step";

const img = (status: "ready" | "waiting" | "failed") => ({ id: "i", url: null, source_url: null, status, error: null });
const base = { publication_status: "published" as const, visible: true, available: true, validation_issues: [] as string[], image_status: [img("ready")], product_type: "t-shirt" };

describe("productState", () => {
  it("shows a finished product as live, with nothing to do", () => expect(productState(base)).toEqual({ tone: "good", label: "Live", note: undefined, fix: undefined }));
  it("gives a published product without a photo one status and one action", () => {
    const s = productState({ ...base, image_status: [], validation_issues: ["no_image", "no_price"] });
    expect([s.label, s.fix]).toEqual(["Live", { label: "Add photo", at: "photos" }]);
  });
  it("asks for nothing while a photo is being prepared", () => expect(productState({ ...base, image_status: [img("waiting")] }).fix).toBeUndefined());
  it("replaces a photo that failed", () => expect(productState({ ...base, image_status: [img("failed")] }).fix?.label).toBe("Replace photo"));
  it("keeps review and hidden states apart from what is missing", () => {
    expect(productState({ ...base, publication_status: "pending_review" })).toMatchObject({ tone: "warn", label: "Waiting for review" });
    expect(productState({ ...base, visible: false, image_status: [] })).toMatchObject({ label: "Hidden by you", fix: { label: "Add photo" } });
  });
  it("offers no fix for a product SceneSeen removed", () => expect(productState({ ...base, publication_status: "removed", image_status: [] }).fix).toBeUndefined());
});

describe("uploadStep", () => {
  const u = { job: null, analysis_version: "1", has_video: true, can_edit: true };
  const ep = (objects: object, live = false) => ({ objects, publication: live ? { version: 1, created_at: "", live } : null });
  it("names the decisions that are left", () => expect(uploadStep(u, ep({ suggested: 8 }))).toEqual({ kind: "review", label: "Review 8 objects", tab: "review" }));
  it("says publish once everything is decided", () => expect(uploadStep(u, ep({ confirmed: 2 })).kind).toBe("publish"));
  it("does not offer to publish a title with nothing confirmed", () => expect(uploadStep(u, ep({ removed: 2 })).kind).toBe("open"));
  it("asks for nothing on a live title", () => expect(needsYou(uploadStep(u, ep({ confirmed: 2 }, true)))).toBe(false));
  it("asks for the video first", () => expect(uploadStep({ ...u, has_video: false, analysis_version: null }).kind).toBe("video"));
  it("asks nothing of someone who may only look", () => expect(needsYou(uploadStep({ ...u, can_edit: false }, ep({ suggested: 3 })))).toBe(false));
});
