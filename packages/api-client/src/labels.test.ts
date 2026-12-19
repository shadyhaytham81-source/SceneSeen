import { expect, test } from "vitest";
import { categoryName, objectLabel, typeName } from "./labels";
test("object names in Arabic", () => {
  expect(objectLabel("Grey shirt", "ar")).toBe("قميص رمادي");
  expect(objectLabel("White t-shirt", "ar")).toBe("تيشيرت أبيض");
  expect(objectLabel("Black sunglasses", "ar")).toBe("نظارة شمس سوداء");
  expect(objectLabel("Sofa", "ar")).toBe("كنبة");
  expect(objectLabel("Omar's lucky coat", "ar")).toBe("Omar's lucky coat");
  expect(objectLabel("Grey shirt", "en")).toBe("Grey shirt");
});
test("category and type names", () => {
  expect(categoryName("accessories", "Jewellery, eyewear, watches", "en")).toBe("Accessories");
  expect(categoryName("bags", "Bags and backpacks", "ar")).toBe("حقائب");
  expect(categoryName("new", "New things", "ar")).toBe("New things");
  expect(typeName("tshirt", "T-shirt", "ar")).toBe("تيشيرت");
});
