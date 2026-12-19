// Visual quality run against the RUNNING product. From apps/web:  node ../../scripts/visual_qa.mjs <shots|axe|perf|record> [outDir]
// Needs: website :3000, API :8000 with the demo; for mobile parts the exported app on 127.0.0.1:8081. AXE=path/to/axe.min.js for axe.
import { createRequire } from "node:module"; import fs from "node:fs"; import path from "node:path";
const require = createRequire(path.join(process.cwd(), "x.js")); const { chromium } = require("@playwright/test");
const ROOT = path.resolve(process.cwd(), "../.."), [, , mode = "shots", out = path.join(ROOT, "docs/screenshots/after")] = process.argv;
fs.mkdirSync(out, { recursive: true });
const pw = JSON.parse(fs.readFileSync(path.join(ROOT, "data/platform/demo_accounts.json")));
const api = async (u) => (await fetch("http://localhost:8000/api/v1" + u)).json();
const SHOW = process.env.SHOW ?? "the-cairo-hour";
const ep = await api("/episodes/" + (await api("/shows/" + SHOW)).seasons[0].episodes[0].id);
const scene = ep.scenes.find((s) => s.exact_count) ?? ep.scenes[0], prod = scene.objects.find((o) => o.exact).exact.product.id;
const brand = (await api("/brands")).items.find((b) => b.name === "Demo Atelier"), spot = scene.objects.find((o) => o.spots.length).spots[0].frame_url;
const APP = "http://localhost:8081", WEB = "http://localhost:3000";
const b = await chromium.launch({ args: ["--host-resolver-rules=MAP localhost 127.0.0.1", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
const web = { home: "/", discover: "/discover", shows: "/shows", show: "/shows/" + SHOW, episode: `/episodes/${ep.id}`, scene: `/scenes/${scene.id}`, product: `/products/${prod}`, brands: "/brands", brand: `/brands/${brand.slug}`, search: "/search?q=jacket", scan: "/scan", saved: "/saved", signin: "/sign-in", about: "/about", how: "/how-it-works", forbrands: "/for-brands", contact: "/contact", notfound: "/nope", player: "/partner-demo.html" };
const work = { producer: { "studio-shows": "/studio", "studio-overview": `/studio/episodes/${ep.id}`, "studio-review": [`/studio/episodes/${ep.id}`, /review/i], "studio-publish": [`/studio/episodes/${ep.id}`, /publish/i] }, brand: { "brand-overview": `/brand/${brand.id}`, "brand-products": `/brand/${brand.id}/products`, "brand-import": `/brand/${brand.id}/import`, "brand-report": `/brand/${brand.id}/report`, "brand-placements": `/brand/${brand.id}/placements` }, verifier: { "admin-verification": "/admin/verification" }, admin: { "admin-overview": "/admin", "admin-users": "/admin/users", "admin-audit": "/admin/audit" } };
const app = { home: "/", discover: "/discover", show: "/shows/" + SHOW, episode: `/episodes/${ep.id}`, scene: `/scenes/${scene.id}`, product: `/products/${prod}`, scan: "/scan", saved: "/saved", profile: "/profile", settings: "/settings" };
const problems = [];
async function ctx(o = {}) {
  const c = await b.newContext({ viewport: o.v ?? { width: 1440, height: 900 }, baseURL: o.base ?? WEB, reducedMotion: o.reduced ? "reduce" : "no-preference", permissions: ["camera"], ...(o.video ? { recordVideo: { dir: out, size: o.v } } : {}), ...(o.touch ? { hasTouch: true, isMobile: true } : {}) });
  if (o.base) await c.addInitScript(() => localStorage.setItem("sceneseen.prefs.v1", JSON.stringify({ onboarded: true, locale: "en", haptics: true })));
  if (o.lang) await c.addCookies([{ name: "lang", value: o.lang, url: WEB }]);
  if (o.who) await c.request.post(WEB + "/api/session", { headers: { origin: WEB }, data: { mode: "login", email: `${o.who}@sceneseen.test`, password: pw[`${o.who}@sceneseen.test`] } });
  if (o.axe) await c.addInitScript({ path: process.env.AXE });
  const p = await c.newPage();
  p.on("pageerror", (e) => problems.push(`${p.url()} ${e}`.slice(0, 220))); p.on("console", (m) => m.type() === "error" && !/401|404/.test(m.text()) && problems.push(`${p.url()} ${m.text()}`.slice(0, 220)));
  return [c, p];
}
async function open(p, t) { const [u, tab] = Array.isArray(t) ? t : [t]; await p.goto(u, { waitUntil: "networkidle" }).catch((e) => problems.push(u + " " + String(e).slice(0, 80))); if (tab) { await p.getByRole("tab", { name: tab }).click(); await p.waitForTimeout(1600); const o = p.getByRole("list", { name: "Objects" }).getByRole("button").first(); if (String(tab).includes("review") && await o.count()) { await o.click(); await p.waitForTimeout(1200); } } }
const each = async (o, list, fn) => { const [c, p] = await ctx(o); for (const [n, t] of Object.entries(list)) { await open(p, t); await fn(p, n); } await c.close(); };
const phoneOk = await fetch("http://127.0.0.1:8081/").then((r) => r.ok, () => false);

if (mode === "shots") {
  const snap = (pre) => async (p, n) => { await p.waitForTimeout(700); if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) problems.push("HSCROLL " + pre + n); await p.screenshot({ path: `${out}/${pre}${n}.jpg`, type: "jpeg", quality: 74 }); };
  await each({}, web, snap("web-"));
  const ph = { v: { width: 390, height: 844 } };
  await each(ph, web, snap("phone-")); await each({ ...ph, lang: "ar" }, web, snap("phone-ar-"));
  await each({ v: { width: 360, height: 640 } }, { home: web.home, scene: web.scene, product: web.product, scan: web.scan }, snap("small-"));
  for (const [who, l] of Object.entries(work)) { await each({ who }, l, snap("")); await each({ who, v: { width: 820, height: 1180 } }, l, snap("tablet-")); }
  if (phoneOk) { await each({ ...ph, base: APP }, app, snap("app-")); await each({ v: { width: 360, height: 640 }, base: APP }, { home: "/", scene: app.scene, scan: app.scan }, snap("app-small-")); }
}
if (mode === "axe") {
  const rep = {};
  const run = (pre) => async (p, n) => { const r = await p.evaluate(async () => { const x = await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa"] }); return x.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, first: v.nodes[0]?.html.slice(0, 140) })); }).catch((e) => [{ id: "axe-failed", impact: String(e).slice(0, 80) }]); if (r.length) rep[pre + n] = r; };
  await each({ axe: 1 }, web, run("web-")); await each({ axe: 1, lang: "ar", v: { width: 390, height: 844 } }, web, run("ar-"));
  for (const [who, l] of Object.entries(work)) await each({ who, axe: 1 }, l, run(""));
  if (phoneOk) await each({ axe: 1, base: APP, v: { width: 390, height: 844 } }, app, run("app-"));
  fs.writeFileSync(`${out}/axe.json`, JSON.stringify(rep, null, 1)); console.log("pages with findings:", Object.keys(rep).length); for (const [k, v] of Object.entries(rep)) console.log(k, v.map((x) => `${x.id}(${x.impact},${x.n})`).join(" "));
}
if (mode === "perf") {                        // 4x CPU slowdown and fast-3G-like network: an ordinary phone, simulated on this Mac
  const rows = {};
  for (const n of ["home", "episode", "scene", "product", "scan"]) {
    const [c, p] = await ctx({ v: { width: 390, height: 844 }, touch: 1 }), s = await c.newCDPSession(p);
    await s.send("Emulation.setCPUThrottlingRate", { rate: 4 }); await s.send("Network.enable"); await s.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 200000, uploadThroughput: 90000 });
    await p.addInitScript(() => { window.__q = { lcp: 0, cls: 0, long: 0 }; new PerformanceObserver((l) => l.getEntries().forEach((e) => (window.__q.lcp = e.startTime))).observe({ type: "largest-contentful-paint", buffered: true }); new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (!e.hadRecentInput) window.__q.cls += e.value; })).observe({ type: "layout-shift", buffered: true }); new PerformanceObserver((l) => l.getEntries().forEach((e) => (window.__q.long += e.duration - 50))).observe({ type: "longtask", buffered: true }); });
    await p.goto(web[n], { waitUntil: "load" }); await p.waitForTimeout(3500);
    const q = await p.evaluate(() => window.__q), kb = await p.evaluate(() => Math.round(performance.getEntriesByType("resource").reduce((a, e) => a + e.transferSize, 0) / 1024));
    const fps = await p.evaluate(() => new Promise((r) => { let n = 0, worst = 0, t0 = performance.now(), last = t0; const step = (t) => { n++; worst = Math.max(worst, t - last); last = t; window.scrollBy(0, 14); t - t0 < 2000 ? requestAnimationFrame(step) : r({ fps: Math.round((n * 1000) / (t - t0)), worst_ms: Math.round(worst) }); }; requestAnimationFrame(step); }));
    rows[n] = { lcp_ms: Math.round(q.lcp), cls: +q.cls.toFixed(3), blocking_ms: Math.round(q.long), transferred_kb: kb, scroll_fps: fps.fps, worst_frame_ms: fps.worst_ms }; await c.close();
  }
  fs.writeFileSync(`${out}/perf.json`, JSON.stringify(rows, null, 1)); console.table(rows);
}
if (mode === "record") {
  const img = Buffer.from(await (await fetch(spot)).arrayBuffer()), ph = { width: 390, height: 844 };
  const rec = async (name, o, fn) => { const [c, p] = await ctx({ ...o, video: 1 }); try { await fn(p); } catch (e) { problems.push(`record ${name}: ${String(e).slice(0, 200)}`); } await p.waitForTimeout(900); const v = p.video(); await c.close(); fs.renameSync(await v.path(), `${out}/${name}.webm`); };
  const W = (p, ms) => p.waitForTimeout(ms);
  await rec("web-scan-to-product", { v: ph }, async (p) => { await p.goto("/scan", { waitUntil: "networkidle" }); await W(p, 1200); await p.locator('input[type="file"]').first().setInputFiles({ name: "s.jpg", mimeType: "image/jpeg", buffer: img }); await p.getByRole("button", { name: "Find this scene" }).click().catch(() => {}); await p.getByText(/^Exact/).first().waitFor({ timeout: 30000 }); await W(p, 1800); await p.mouse.wheel(0, 400); await W(p, 900); });
  await rec("web-scene-hotspots", { v: { width: 1440, height: 900 } }, async (p) => { await p.goto(web.scene, { waitUntil: "networkidle" }); await W(p, 1000); for (const h of (await p.locator("button[data-hotspot], [data-hotspot] button").all()).slice(0, 3)) { await h.click(); await W(p, 1000); } await p.locator(`a[href^="/products/"]`).first().click(); await W(p, 2000); await p.goBack(); await W(p, 1500); });
  await rec("web-home", { v: { width: 1440, height: 900 } }, async (p) => { await p.goto("/", { waitUntil: "load" }); await W(p, 1600); for (let i = 0; i < 14; i++) { await p.mouse.wheel(0, 260); await W(p, 160); } });
  await rec("web-player", { v: { width: 1440, height: 900 } }, async (p) => { await p.goto(web.player, { waitUntil: "networkidle" }); await W(p, 1500); await p.getByRole("button", { name: /shop the scene/i }).first().click(); await W(p, 2200); await p.getByRole("button", { name: /continue/i }).first().click(); await W(p, 1200); });
  await rec("studio-review", { v: { width: 1440, height: 900 }, who: "producer" }, async (p) => { await open(p, work.producer["studio-review"]); for (let i = 0; i < 4; i++) { await p.keyboard.press("j"); await W(p, 900); } });
  await rec("brand-report", { v: { width: 1440, height: 900 }, who: "brand" }, async (p) => { await p.goto(work.brand["brand-report"], { waitUntil: "load" }); await W(p, 3200); });
  if (phoneOk) {
    await rec("app-open-and-browse", { v: ph, base: APP, touch: 1 }, async (p) => { await p.goto("/", { waitUntil: "load" }); await W(p, 2600); const s = p.getByText(/^skip/i).first(); if (await s.isVisible().catch(() => false)) { await s.click(); await W(p, 1200); } await p.mouse.wheel(0, 500); await W(p, 1200); await p.goto(app.scene, { waitUntil: "networkidle" }); await W(p, 2000); });
    await rec("app-scan", { v: ph, base: APP, touch: 1 }, async (p) => { await p.goto("/scan", { waitUntil: "networkidle" }); await W(p, 2500); const g = p.getByRole("button", { name: /photo|gallery|library/i }).first(); const [f] = await Promise.all([p.waitForEvent("filechooser", { timeout: 8000 }), g.click()]); await f.setFiles({ name: "s.jpg", mimeType: "image/jpeg", buffer: img }); await p.getByText(/Exact match/).first().waitFor({ timeout: 40000 }); await W(p, 2600); });
  }
}
console.log("PROBLEMS", problems.length); [...new Set(problems)].slice(0, 30).forEach((x) => console.log(" ", x)); await b.close();
