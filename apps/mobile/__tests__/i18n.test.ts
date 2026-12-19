import en from "../src/i18n/en";
import ar from "../src/i18n/ar";
import { translate } from "../src/i18n";

const keys = (o: object) => Object.keys(o).sort();
const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

describe("i18n parity", () => {
  it("has the same keys in en and ar", () => expect(keys(ar)).toEqual(keys(en)));
  it("has no empty strings", () => { for (const [k, v] of Object.entries(ar)) expect([k, v.trim().length > 0]).toEqual([k, true]); });
  it("keeps the same {placeholders} in every key", () => {
    for (const k of Object.keys(en) as (keyof typeof en)[]) expect([k, vars(ar[k])]).toEqual([k, vars(en[k])]);
  });
  it("fills placeholders", () => expect(translate("en", "common.episodeShort", { season: 1, episode: 4 })).toBe("S1 E4"));
  it("never shows a percentage-like similarity wording", () => { for (const v of [...Object.values(en), ...Object.values(ar)]) expect(v).not.toMatch(/%|percent|٪/i); });
});
