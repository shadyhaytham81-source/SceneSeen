/** Mirrors backend/schemas.py. Only the fields the app uses. */
export type Product = {
  id: string;
  brand_id: string;
  brand_name: string | null;
  title: string;
  category: string;
  price: number | null;
  image_url: string | null;
  colour?: string | null; // of the photo in image_url
};

export type Box = { x: number; y: number; w: number; h: number }; // fractions of the photo

export type DetectedItem = { id: string; category: string; label: string | null; box: Box };

export type Match = { id: string; rank: number; label: 'Exact' | 'Similar'; product: Product; link: string };

export type Verdict = 'yes' | 'mid' | 'no';

/** What the detector thinks a garment is: product types (likeliest first), and the colour and pattern if it was sure. */
export type Guess = { types: string[]; colour: string | null; pattern?: string | null };

/** What the viewer says it is. null: the detector's types / any colour / any pattern. */
export type Choice = { type: string | null; colour: string | null; pattern?: string | null };

/** One choice in "Pick the closest one": a type, and the closest product of that type. */
export type Option = { type: string; product: Product };

export type ItemResult = {
  item: DetectedItem;
  matches: Match[];
  guess?: Guess | null; // missing on scans made before tap to fix
  chosen?: Choice | null;
  other_colours?: boolean; // nothing in the chosen colour, so other colours are shown
  other_patterns?: boolean; // the same for the chosen pattern
};

export type ProductDetail = { product: Product; images: string[]; similar: Product[]; link: string };
