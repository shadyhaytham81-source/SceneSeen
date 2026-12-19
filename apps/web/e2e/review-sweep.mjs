// Read-only page sweep of the local website review: every role (via /preview), desktop + phone, English + Arabic.
// Follows links only; never clicks buttons or submits forms. Usage: ONLY=admin COMBOS=desk-en,mob-en OUT=$TMPDIR/sweep node apps/web/e2e/review-sweep.mjs (site on BASE, default http://127.0.0.1:3320).
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(new URL("../package.json", import.meta.url));
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3320";
const OUT = process.env.OUT || `${process.env.TMPDIR || "/tmp"}/sceneseen-sweep`;
fs.mkdirSync(OUT + "/shots", { recursive: true });
const SKIP = /^\/(r|api|preview|q)\/|\.csv|\/sign-out|\/logout|^\/embed\//;
const roles = [
  { name: "guest", role: null, start: ["/", "/discover", "/shows", "/brands", "/search", "/scan", "/saved", "/sign-in", "/register", "/about", "/how-it-works", "/for-brands", "/for-productions", "/contact", "/privacy", "/terms"] },
  { name: "viewer", role: "viewer", start: ["/account", "/saved"] },
  { name: "business", role: "brand", start: ["/business"] },
  { name: "production", role: "producer", start: ["/studio"] },
  { name: "stylist", role: "stylist", start: ["/studio"] },
  { name: "verification", role: "verifier", start: ["/control/verification", "/control"] },
  { name: "admin", role: "admin", start: ["/studio", "/control", "/control/intelligence", "/business"] },
];
const CAP = Number(process.env.CAP || 40);
const results = [];

async function asRole(ctx, role) {
  const p = await ctx.newPage();
  await p.goto(BASE + "/preview", { waitUntil: "domcontentloaded" });
  if (role) {
    const s = await p.evaluate(async (r) => (await fetch("/api/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ role: r }) })).status, role);
    if (s !== 200 && s !== 204) throw Error("switch to " + role + " answered " + s);
  }
  await p.close();
}

async function check(ctx, path, combo, tag) {
  const p = await ctx.newPage();
  const consoleErr = [], bad = [], pageErr = [];
  p.on("console", (m) => { if (m.type() === "error") consoleErr.push(m.text().slice(0, 160)); });
  p.on("pageerror", (e) => pageErr.push(String(e).slice(0, 160)));
  p.on("response", (r) => { const u = r.url(); if (r.status() >= 400 && u.startsWith(BASE)) bad.push(r.status() + " " + u.replace(BASE, "")); });
  let status = 0, links = [];
  try {
    const r = await p.goto(BASE + path, { waitUntil: "networkidle", timeout: 30000 });
    status = r ? r.status() : 0;
    await p.waitForTimeout(600);
    const info = await p.evaluate((isAr) => {
      const d = document.documentElement, main = document.querySelector("main") || document.body;
      const overflow = d.scrollWidth - window.innerWidth;
      const h1 = (document.querySelector("h1")?.textContent || "").trim().slice(0, 60);
      const alerts = [...document.querySelectorAll("[role=alert]")].map((a) => a.textContent.trim()).filter(Boolean).slice(0, 3);
      const links = [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")).filter((h) => h && h.startsWith("/"));
      let english = [];
      if (isAr) {
        const w = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
        for (let n; (n = w.nextNode());) {
          const t = n.textContent.trim(), el = n.parentElement;
          if (!t || !el || el.closest("script,style,[lang=en],code") || !el.getClientRects().length) continue;
          if (/[A-Za-z]{3,}.*\s+[A-Za-z]{3,}/.test(t) && !/[؀-ۿ]/.test(t)) english.push(t.slice(0, 50));
        }
      }
      const small = [...document.querySelectorAll("a,button")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 32 && r.width < 32 && getComputedStyle(e).visibility !== "hidden"; }).length;
      // Broken = finished loading with no pixels (blocked by CSP, 404, bad URL). Lazy images not yet requested are skipped.
      const brokenImages = [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.currentSrc).map((i) => i.currentSrc.slice(0, 90));
      return { overflow, h1, alerts, links, brokenImages: brokenImages.length, brokenSample: brokenImages.slice(0, 2), english: [...new Set(english)].slice(0, 6), dir: d.dir, lang: d.lang, small, title: document.title };
    }, combo.lang === "ar");
    links = info.links;
    const name = `${tag}_${combo.id}_${path.replace(/[^a-z0-9]+/gi, "_").slice(0, 60)}`;
    if (combo.shots) await p.screenshot({ path: `${OUT}/shots/${name}.jpg`, type: "jpeg", quality: 55 });
    results.push({ tag, combo: combo.id, path, final: p.url().replace(BASE, ""), status, ...info, links: undefined, consoleErr: [...new Set(consoleErr)].slice(0, 4), pageErr, bad: [...new Set(bad)].slice(0, 6) });
  } catch (e) {
    results.push({ tag, combo: combo.id, path, status, failed: String(e).slice(0, 200), consoleErr, pageErr, bad });
  }
  await p.close();
  return links;
}

const combos = [
  { id: "desk-en", viewport: { width: 1440, height: 900 }, lang: "en", shots: true },
  { id: "desk-ar", viewport: { width: 1440, height: 900 }, lang: "ar", shots: true },
  { id: "mob-en", viewport: { width: 390, height: 844 }, mobile: true, lang: "en", shots: true },
  { id: "mob-ar", viewport: { width: 390, height: 844 }, mobile: true, lang: "ar", shots: true },
];

const onlyCombos = process.env.COMBOS ? process.env.COMBOS.split(",") : null;
const browser = await chromium.launch({ headless: true });
const only = process.env.ONLY ? process.env.ONLY.split(",") : null;
for (const R of roles) {
  if (only && !only.includes(R.name)) continue;
  let routes = null;
  for (const combo of combos.filter((c) => !onlyCombos || onlyCombos.includes(c.id))) {
    const ctx = await browser.newContext({ viewport: combo.viewport, isMobile: !!combo.mobile, hasTouch: !!combo.mobile, deviceScaleFactor: 1 });
    await ctx.addCookies([{ name: "lang", value: combo.lang, url: BASE }]);
    await asRole(ctx, R.role);
    if (!routes) {                                   // discover the routes once, desktop English, breadth first
      const seen = new Set(), queue = [...R.start];
      routes = [];
      while (queue.length && routes.length < CAP) {
        const path = queue.shift().split("#")[0];
        if (seen.has(path) || SKIP.test(path)) continue;
        seen.add(path); routes.push(path);
        const links = await check(ctx, path, combo, R.name);
        for (const l of links) { const k = l.split("#")[0]; if (!seen.has(k) && !SKIP.test(k) && (R.role === null ? !/^\/(business|studio|control|account)/.test(k) : true)) queue.push(k); }
      }
    } else {
      for (const path of routes) await check(ctx, path, combo, R.name);
    }
    await ctx.close();
    fs.writeFileSync(OUT + "/results.json", JSON.stringify(results, null, 1));
    console.log(R.name, combo.id, "pages", routes.length, "total results", results.length);
  }
}
await browser.close();
fs.writeFileSync(OUT + "/results.json", JSON.stringify(results, null, 1));
console.log("done", results.length);
