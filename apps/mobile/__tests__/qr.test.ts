import { firstTime, parseQrPayload, resetReported } from "../src/lib/qr";

const WEB = "https://sceneseen.example";
describe("parseQrPayload", () => {
  it.each([
    ["https://sceneseen.example/q/ABC123", "ABC123"],
    ["https://www.sceneseen.example/q/abc-12_x/?utm=1", "abc-12_x"],
    ["sceneseen://q/XyZ789", "XyZ789"],
    ["SCENESEEN://q/XyZ789#top", "XyZ789"],
  ])("accepts %s", (input, code) => expect(parseQrPayload(input, WEB)).toEqual({ ok: true, code }));

  it.each([
    "https://evil.example/q/ABC123",          // another host
    "http://sceneseen.example/q/ABC123",      // not https
    "https://sceneseen.example/shows/x",      // not a /q/ path
    "https://sceneseen.example/q/",           // no code
    "https://sceneseen.example/q/ab",         // too short
    "https://sceneseen.example/q/ABC/extra",  // extra path
    "sceneseen://shows/x", "WIFI:S:x;;", "just text", "javascript:alert(1)",
  ])("rejects %s politely", (input) => expect(parseQrPayload(input, WEB)).toEqual({ ok: false, reason: "unsupported" }));

  it("reports empty input", () => expect(parseQrPayload("  ", WEB)).toEqual({ ok: false, reason: "empty" }));
});
describe("firstTime (qrScanned once per code)", () => {
  it("is true once per code", () => {
    resetReported();
    expect([firstTime("A"), firstTime("A"), firstTime("B")]).toEqual([true, false, true]);
  });
});
