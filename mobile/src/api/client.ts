import { baseUrl } from './config';
import type { ItemResult, ProductDetail, Verdict } from './types';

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
  async scan(image: Blob, kind: 'camera' | 'screenshot'): Promise<ItemResult[]> {
    const form = new FormData();
    form.append('image', image, 'scan.jpg');
    form.append('kind', kind);
    const { scan_id } = await request<{ scan_id: string }>('/scans', { method: 'POST', body: form });
    return (await request<{ items: ItemResult[] }>(`/scans/${scan_id}/results`)).items;
  },
  rate: (itemId: string, productId: string, verdict: Verdict | null) =>
    request<void>('/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item_id: itemId, product_id: productId, verdict }),
    }),
  product: (id: string) => request<ProductDetail>(`/products/${encodeURIComponent(id)}`),
};

/** Catalogue photos come from our backend (resized) or from a brand's own site (as they are). */
export function imageUrl(path: string | null, width: number): string | undefined {
  if (!path) return undefined;
  if (path.startsWith('/')) return `${baseUrl}${path}?w=${width}`;
  // Shopify resizes its photos on request; the originals are several megabytes
  return path.startsWith('https://cdn.shopify.com/') ? `${path}${path.includes('?') ? '&' : '?'}width=${width}` : path;
}

export const linkUrl = (path: string) => baseUrl + path;
