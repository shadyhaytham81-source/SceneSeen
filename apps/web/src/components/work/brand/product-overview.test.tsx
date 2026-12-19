import { afterEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { BrandPlacement, BrandProduct, BrandReport, Counts } from "@sceneseen/api-client";
import { api } from "@/lib/api";
import { ProductOverview } from "./product-overview";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({ api: { brand: { placements: vi.fn(), report: vi.fn() } } }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const product = {
  id: "jacket", title: "Field jacket", price: 30, currency: "EGP",
  images: ["/coat.jpg"], image_url: "/coat.jpg", description: "", available: true, sku: "J1",
} as BrandProduct;
const jacket = { id: product.id, title: product.title };
const base = {
  status: "approved", product: jacket, spans: [[12, 15]], duration: 100,
  frame_url: "/scene.jpg", observed_seconds: 3, first_seen: 12,
  episode: { id: "episode", season: 1, number: 2 }, show: { title: "A title", kind: "series" },
} as BrandPlacement;
const zero: Counts = { impression: 0, product_view: 0, store_click: 0, save: 0, scan: 0, qr_scan: 0, click_through_rate: null };

let root: Root | undefined;
async function preview() {
  const mount = document.createElement("div");
  root = createRoot(mount);
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: vi.fn() });
  await act(async () => root?.render(<ProductOverview brand="brand" selected={product} onClose={() => {}} />));
  return mount;
}
afterEach(async () => {
  await act(async () => root?.unmount());
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("shows a product's approved credits and separates recorded Similar activity", async () => {
  vi.mocked(api.brand.placements).mockResolvedValue({ items: [
    { ...base, id: "shown" },
    { ...base, id: "disputed", status: "disputed", frame_url: "/disputed.jpg" },
    { ...base, id: "brand-only", product: null, frame_url: "/brand-only.jpg" },
    { ...base, id: "other", product: { id: "other", title: "Other" }, frame_url: "/other.jpg" },
  ] });
  vi.mocked(api.brand.report).mockResolvedValue({
    engagement: { ...zero, product_view: 5 }, engagement_similar: { ...zero, impression: 3 },
  } as BrandReport);
  const mount = await preview();
  expect(api.brand.report).toHaveBeenCalledWith("brand", expect.objectContaining({ product_id: product.id }));
  expect([...mount.querySelectorAll("img")].map((img) => img.getAttribute("src"))).toEqual(["/coat.jpg", "/scene.jpg"]);
  expect(mount.textContent).toContain("0:12–0:15");
  expect(mount.textContent).toContain("Up to 3 s on screen");
  const similar = mount.querySelector("details");
  expect(similar?.textContent).toContain("Similar recommendations");
  expect(similar?.querySelector("dd")?.textContent).toBe("3");
});

it("keeps an unavailable report distinct from empty credits and recorded zero activity", async () => {
  vi.mocked(api.brand.placements).mockResolvedValue({ items: [] });
  vi.mocked(api.brand.report).mockRejectedValue(new Error("Report unavailable"));
  const mount = await preview();
  expect(mount.textContent).toContain("No verified appearances");
  expect(mount.textContent).toContain("Try again");
  expect(mount.textContent).not.toContain("No activity recorded");
});

