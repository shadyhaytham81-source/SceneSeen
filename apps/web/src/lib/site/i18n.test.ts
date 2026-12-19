import { expect, it } from "vitest";
import { dictionaries, makeT } from "./i18n";
import { safePath } from "./format";

it("English and Arabic have exactly the same keys, and Arabic is never blank", () => {
  const en = Object.keys(dictionaries.en).sort(), ar = Object.keys(dictionaries.ar).sort();
  expect(ar).toEqual(en);
  for (const k of ar) expect((dictionaries.ar as Record<string, string>)[k].trim(), k).not.toBe("");
});
it("placeholders match between languages", () => {
  const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const k of Object.keys(dictionaries.en)) expect(vars((dictionaries.ar as Record<string, string>)[k]), k).toBe(vars((dictionaries.en as Record<string, string>)[k]));
});
it("interpolates", () => { expect(makeT("en")("common.page", { n: 2, total: 5 })).toBe("Page 2 of 5"); });
it("safePath only allows same-site paths", () => {
  expect(safePath("/scan")).toBe("/scan");
  for (const bad of ["//evil.com", "https://evil.com", "/\\evil.com", "javascript:1", null, ""]) expect(safePath(bad as string | null, "/x")).toBe("/x");
});
