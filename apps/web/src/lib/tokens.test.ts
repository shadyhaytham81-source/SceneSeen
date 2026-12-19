import { readFileSync } from "node:fs";
import { color } from "@sceneseen/design-tokens";
import { expect, it } from "vitest";
it("CSS theme and design tokens agree", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  for (const [k, v] of Object.entries(color)) {
    const name = k.replace(/([A-Z])/g, "-$1").toLowerCase();
    expect(css, name).toContain(`--color-${name}: ${v};`);
  }
});
const lum = (h: string) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!; };
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
it.each([["text", "canvas"], ["text", "raised"], ["muted", "canvas"], ["muted", "surface"], ["muted", "raised"], ["goldInk", "gold"], ["gold", "canvas"], ["gold", "goldDeep"], ["teal", "canvas"], ["teal", "tealDeep"], ["tealInk", "teal"], ["stop", "surface"], ["stopInk", "stop"], ["go", "surface"]] as const)("%s on %s is readable", (a, b) => {
  expect(ratio(color[a], color[b])).toBeGreaterThanOrEqual(4.5);
});
