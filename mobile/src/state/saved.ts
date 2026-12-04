import type { Product } from '@/api/types';

import { createStore } from './createStore';

const store = createStore<Product[]>('sceneseen.saved.v1', []);

export const useSaved = store.use;

export function useIsSaved(id: string) {
  return store.use().some((p) => p.id === id);
}

export function toggleSaved(product: Product) {
  store.set((all) => (all.some((p) => p.id === product.id) ? all.filter((p) => p.id !== product.id) : [product, ...all]));
}
