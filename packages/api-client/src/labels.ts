/** The analysis names objects in English ("Grey shirt"). These 38 kinds and the colours are fixed lists, so Arabic is a dictionary, not a machine translation.
 *  A name a person typed that is not in the lists is shown as they typed it. */
const N: Record<string, [string, "m" | "f"]> = {
  "shirt": ["قميص", "m"], "t-shirt": ["تيشيرت", "m"], "jacket": ["جاكيت", "m"], "suit": ["بدلة", "f"], "dress": ["فستان", "m"], "trousers": ["بنطلون", "m"], "sneakers": ["حذاء رياضي", "m"], "shoes": ["حذاء", "m"], "hat / cap": ["قبعة", "f"],
  "watch": ["ساعة", "f"], "sunglasses": ["نظارة شمس", "f"], "eyeglasses": ["نظارة", "f"], "handbag": ["حقيبة يد", "f"], "backpack": ["حقيبة ظهر", "f"], "jewelry": ["مجوهرات", "f"], "smartphone": ["هاتف", "m"], "laptop": ["لابتوب", "m"],
  "tablet": ["تابلت", "m"], "headphones": ["سماعات", "f"], "television": ["تلفزيون", "m"], "camera": ["كاميرا", "f"], "car": ["سيارة", "f"], "motorcycle": ["دراجة نارية", "f"], "beverage bottle": ["زجاجة مشروب", "f"], "soft drink can": ["علبة مشروب", "f"],
  "coffee cup": ["كوب قهوة", "m"], "drinking glass": ["كوب", "m"], "food packaging": ["عبوة طعام", "f"], "sofa": ["كنبة", "f"], "armchair": ["فوتيه", "m"], "chair": ["كرسي", "m"], "table": ["طاولة", "f"], "bed": ["سرير", "m"], "lamp": ["مصباح", "m"],
  "home appliance": ["جهاز منزلي", "m"], "cosmetics": ["مستحضرات تجميل", "f"], "perfume": ["عطر", "m"], "skincare product": ["منتج عناية بالبشرة", "m"],
};
const C: Record<string, [string, string]> = {
  black: ["أسود", "سوداء"], white: ["أبيض", "بيضاء"], grey: ["رمادي", "رمادية"], gray: ["رمادي", "رمادية"], red: ["أحمر", "حمراء"], blue: ["أزرق", "زرقاء"], green: ["أخضر", "خضراء"], yellow: ["أصفر", "صفراء"], orange: ["برتقالي", "برتقالية"],
  brown: ["بني", "بنية"], beige: ["بيج", "بيج"], pink: ["وردي", "وردية"], purple: ["بنفسجي", "بنفسجية"], gold: ["ذهبي", "ذهبية"], silver: ["فضي", "فضية"], navy: ["كحلي", "كحلية"], teal: ["أزرق مخضر", "زرقاء مخضرة"], cream: ["كريمي", "كريمية"],
};
export function objectLabel(label: string, lang: string): string {
  if (lang !== "ar") return label;
  const k = label.trim().toLowerCase();
  if (N[k]) return N[k][0];
  const i = k.indexOf(" "), c = C[k.slice(0, i)], n = N[k.slice(i + 1)];
  return i > 0 && c && n ? `${n[0]} ${c[n[1] === "m" ? 0 : 1]}` : label;
}
export function colorName(color: string, lang: string): string { return lang === "ar" ? C[color.toLowerCase()]?.[0] ?? color : color; }

const CAT: Record<string, [string, string]> = {
  tops: ["Tops", "قمصان وتيشيرتات"], upper_layers: ["Hoodies and knitwear", "هوديز وتريكو"], outerwear: ["Jackets", "جواكيت"], trousers: ["Trousers", "بناطيل"], shorts: ["Shorts", "شورتات"], skirts_dresses: ["Dresses and skirts", "فساتين وتنانير"],
  sets: ["Sets", "أطقم"], sleepwear: ["Sleepwear", "ملابس نوم"], one_piece: ["Jumpsuits", "جمبسوت"], headwear: ["Hats", "قبعات"], footwear: ["Shoes", "أحذية"], socks: ["Socks", "جوارب"], bags: ["Bags", "حقائب"], accessories: ["Accessories", "إكسسوارات"], home: ["Home", "المنزل"],
};
const TYPE_AR: Record<string, string> = {
  polo: "بولو", overshirt: "أوفرشيرت", sweatshirt: "سويت شيرت", hoodie: "هودي", cardigan: "كارديجان", sweater: "سويتر", vest: "فيست", blazer: "بليزر", coat: "معطف", jacket: "جاكيت", pajama_set: "طقم بيجاما", pajama_shorts: "شورت بيجاما", set: "طقم", swim_shorts: "شورت سباحة",
  sweat_shorts: "شورت قطني", denim_shorts: "شورت جينز", shorts: "شورت", sweatpants: "بنطلون رياضي", leggings: "ليجنز", jeans: "جينز", lounge_pants: "بنطلون منزلي", trousers: "بنطلون", skirt: "تنورة", dress: "فستان", onesie: "أفرول", jersey: "جيرسي", tank_top: "تانك توب",
  long_sleeve_tee: "تيشيرت بكم طويل", knit_top: "توب تريكو", shirt: "قميص", tshirt: "تيشيرت", top: "توب", cap: "كاب", bucket_hat: "قبعة باكيت", beanie: "بيني", hat: "قبعة", bandana: "باندانا", socks: "جوارب", sneakers: "حذاء رياضي", shoes: "حذاء", backpack: "حقيبة ظهر",
  tote_bag: "حقيبة توت", bag: "حقيبة", jewelry: "مجوهرات", eyewear: "نظارات", watch: "ساعة", towel: "منشفة", candle: "شمعة",
};
/** Short category name. The full taxonomy name is the fallback. */
export function categoryName(id: string, name: string, lang: string): string { const c = CAT[id]; return c ? c[lang === "ar" ? 1 : 0] : name; }
export function typeName(id: string, name: string, lang: string): string { return lang === "ar" ? TYPE_AR[id] ?? name : name; }
