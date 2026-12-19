/** What an object is, in the words a shopper uses, from the analysis label ("Grey shirt" -> top). Fixed list; unknown nouns become their own kind. */
const KINDS: Record<string, string[]> = {
  top: ["shirt", "t-shirt", "tshirt", "polo", "top", "tank", "sweater", "sweatshirt", "hoodie", "cardigan", "vest", "knitwear"],
  jacket: ["jacket", "coat", "blazer", "suit", "overshirt"],
  bottom: ["trousers", "pants", "jeans", "shorts", "skirt"],
  dress: ["dress"],
  shoes: ["sneakers", "shoes", "boots", "sandals", "heels"],
  bag: ["handbag", "backpack", "bag", "luggage"],
  sunglasses: ["sunglasses"],
  glasses: ["eyeglasses", "glasses"],
  watch: ["watch"],
  jewelry: ["jewelry", "jewellery", "necklace", "ring", "bracelet", "earrings"],
  home: ["sofa", "armchair", "chair", "table", "lamp", "home appliance"],
  tech: ["phone", "laptop", "tablet", "headphones", "television", "camera"],
};
const COLORS = new Set(["black", "white", "grey", "gray", "red", "blue", "green", "yellow", "orange", "brown", "beige", "pink", "purple", "gold", "silver", "navy", "cream", "tan"]);
/** Kind id for an object label. Colour words and "Kids"/"Mens" style prefixes are ignored. */
export function kindOf(label: string): string {
  const words = label.toLowerCase().trim().split(/\s+/).filter((w) => !COLORS.has(w));
  const joined = words.join(" ");
  for (const [kind, nouns] of Object.entries(KINDS)) if (nouns.includes(joined) || nouns.includes(words[words.length - 1] ?? "")) return kind;
  return words[words.length - 1] ?? "other";
}
export const KNOWN_KINDS = Object.keys(KINDS);
