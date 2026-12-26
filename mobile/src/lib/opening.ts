import type { Product } from '@/api/types';

type Point = { x: number; y: number };

let last: { product: Product; from: Point } | null = null;

/** The tile that was just tapped, so the product page can start with its name, photo and colour before it has loaded. */
export const opening = {
  set: (product: Product, from: Point) => {
    last = { product, from };
  },
  get: (id: string) => (last?.product.id === id ? last : null),
};
