/** Mirrors backend/schemas.py. Only the fields the app uses. */
export type Product = {
  id: string;
  brand_id: string;
  brand_name: string | null;
  title: string;
  category: string;
  price: number | null;
  image_url: string | null;
};

export type Box = { x: number; y: number; w: number; h: number }; // fractions of the photo

export type DetectedItem = { scene?: number; id: string; category: string; label: string | null; box: Box };

export type Match = { id: string; rank: number; label: 'Exact' | 'Similar'; product: Product; link: string };

export type Verdict = 'yes' | 'mid' | 'no';

export type ItemResult = { item: DetectedItem; matches: Match[] };

export type ProductDetail = { product: Product; images: string[]; similar: Product[]; link: string };
