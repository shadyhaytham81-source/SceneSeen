import { baseUrl } from './config';
import type { Choice, ItemResult, Option, ProductDetail, Verdict } from './types';

export class ApiError extends Error {
  constructor(readonly status: number) {
    super(`Request failed (${status})`);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(baseUrl + path, init);
  if (!res.ok) throw new ApiError(res.status);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const api = {
  /** `still`: for a video, the frame the server looked at (the boxes are drawn on it). */
  async scan(
    image: Blob,
    kind: 'camera' | 'screenshot' | 'video',
  ): Promise<{ scanId: string; items: ItemResult[]; still: string | null }> {
    const form = new FormData();
    form.append('image', image, kind === 'video' ? 'scan.mp4' : 'scan.jpg');
    form.append('kind', kind);
    const { scan_id, still } = await request<{ scan_id: string; still?: string | null }>('/scans', {
      method: 'POST',
      body: form,
    });
    const { items } = await request<{ items: ItemResult[] }>(`/scans/${scan_id}/results`);
    return { scanId: scan_id, items, still: still ?? null };
  },
  /** Tap to fix: search one garment again as the viewer says it is. */
  refine: (scanId: string, itemId: string, choice: Choice & { asked?: boolean }) =>
    request<ItemResult>(`/scans/${scanId}/items/${itemId}/refine`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(choice),
    }),
  /** The choices of "Pick the closest one"; empty when the garment is clear. */
  options: (scanId: string, itemId: string) => request<Option[]>(`/scans/${scanId}/items/${itemId}/options`),
  rate: (itemId: string, productId: string, verdict: Verdict | null) =>
    request<void>('/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item_id: itemId, product_id: productId, verdict }),
    }),
  /** `image`: the photo the viewer tapped, which then comes first. */
  product: (id: string, image?: string | null) =>
    request<ProductDetail>(`/products/${encodeURIComponent(id)}${image ? `?image=${encodeURIComponent(image)}` : ''}`),
};

/** Catalogue photos come from our backend (resized) or from a brand's own site (as they are). */
export function imageUrl(path: string | null, width: number): string | undefined {
  if (!path) return undefined;
  if (path.startsWith('/')) return `${baseUrl}${path}?w=${width}`;
  // Shopify resizes its photos on request; the originals are several megabytes
  return path.startsWith('https://cdn.shopify.com/') ? `${path}${path.includes('?') ? '&' : '?'}width=${width}` : path;
}

/** The same photo without its background. Answers 404 when there is no good one. */
export const cutoutUrl = (productId: string, image: string) =>
  `${baseUrl}/products/${encodeURIComponent(productId)}/cutout?image=${encodeURIComponent(image)}`;

/** The scan in grey with a hole where the garment is, to lay over the photo. Answers 404 when there is no outline. */
export const spotlightUrl = (scanId: string, itemId: string) => `${baseUrl}/scans/${scanId}/items/${itemId}/spotlight`;

export const linkUrl = (path: string) => baseUrl + path;
