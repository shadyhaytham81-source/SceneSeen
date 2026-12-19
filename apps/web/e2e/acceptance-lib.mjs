import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
export const BASE = process.env.SS_BASE || "http://192.168.100.5:3000";
export const API = "http://192.168.100.5:8000";
export const ROOT = "/Users/shady/Projects/SceneSeen";
export const OUT = `${ROOT}/docs/acceptance/2026-12-04`;
const accounts = JSON.parse(fs.readFileSync(`${ROOT}/data/platform/demo_accounts.json`, "utf8"));
export const pw = (email) => accounts[email];
export const log = (...a) => { const l = `[${new Date().toISOString().slice(11,19)}] ${a.join(" ")}`; console.log(l); fs.appendFileSync(`${OUT}/run.log`, l + "\n"); };
export async function launch(opts = {}) {
  const browser = await chromium.launch({ headless: true });
  return browser;
}
export async function ctx(browser, mobile = false) {
  return browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1360, height: 900 } });
}
const CACHE = "/private/tmp/claude-501/s/053083871445/scratchpad/sess-";
export async function signIn(page, email, password) {
  const f = CACHE + email + ".json";
  if (fs.existsSync(f)) {
    await page.context().addCookies(JSON.parse(fs.readFileSync(f, "utf8")));
    const r = await page.request.get(`${BASE}/api/proxy/me`);
    if (r.ok()) return;
  }
  await signInFresh(page, email, password);
  fs.writeFileSync(f, JSON.stringify(await page.context().cookies()));
}
async function signInFresh(page, email, password) {
  await page.goto(`${BASE}/sign-in`);
  await page.waitForLoadState("networkidle"); await page.waitForTimeout(1500);
  await page.getByLabel(/e-?mail/i).fill(email);
  await page.getByLabel(/^password/i).fill(password);
  await page.getByRole("main").getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"), { timeout: 20000 });
}
export async function shot(page, name, full = true) {
  const f = `${OUT}/${name}.png`;
  await page.screenshot({ path: f, fullPage: full });
  log("shot", name);
  return f;
}
export const timer = () => { const t = Date.now(); return () => ((Date.now() - t) / 1000).toFixed(1) + "s"; };
export async function dump(page, sel = "main") {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel) || document.body;
    const q = (s) => [...el.querySelectorAll(s)].map((e) => (e.innerText || e.value || e.getAttribute("aria-label") || e.placeholder || "").trim().slice(0, 60));
    return { url: location.href, h: q("h1,h2,h3"), links: [...el.querySelectorAll("a")].map((a) => a.innerText.trim().slice(0, 40) + " -> " + a.getAttribute("href")), buttons: q("button"), inputs: [...el.querySelectorAll("input,select,textarea")].map((i) => `${i.tagName}:${i.type}:${i.name || i.id}:${i.getAttribute("aria-label") || i.placeholder || ""}`) };
  }, sel);
}
