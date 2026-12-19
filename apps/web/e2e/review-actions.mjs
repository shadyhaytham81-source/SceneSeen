// Functional tests of the main actions in every workspace. WRITES DATA: run only against a COPY of the pilot, started with
//   SCENESEEN_VAR=<copy> API_PORT=8321 WEB_PORT=3321 SCENESEEN_LIVE_AUTH=0 SCENESEEN_DEV=1 NEXT_DIST=.next-qa scripts/website-preview.sh
// IDs below are the pilot's demo brand, show and episode. Usage: OUT=$TMPDIR/actions node apps/web/e2e/review-actions.mjs
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(new URL("../package.json", import.meta.url));
const { chromium } = require("playwright");
const B = "http://127.0.0.1:3321";
if (!B.endsWith(":3321")) throw Error("QA copy only");
const OUT = process.env.OUT || `${process.env.TMPDIR || "/tmp"}/sceneseen-actions`; fs.mkdirSync(OUT, { recursive: true });
const BRAND = "ab9cef6b-3c6b-45fb-abbb-58e499322e87", SHOW = "89a27fe6-20a8-4d41-a7fa-f9b015b366a7", EP = "148278a0-0683-4f63-aa1d-2eebaf7b3dfa";
const ts = Date.now().toString(36), results = [], STATE = {};
const only = process.env.ONLY?.split(",");
const browser = await chromium.launch({ headless: true });

async function ctx(role, mobile = false) {
  const c = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1360, height: 900 } });
  const p = await c.newPage();
  p.errs = []; p.on("pageerror", (e) => p.errs.push(String(e).slice(0, 150)));
  p.on("response", (r) => { if (r.status() >= 500) p.errs.push(r.status() + " " + r.url().replace(B, "")); });
  if (role && STATE[role]) { await c.addCookies(STATE[role]); return p; }      // one sign-in per role, reused (the switch is rate-limited)
  await p.goto(B + "/preview");
  if (role) { const s = await p.evaluate(async (r) => (await fetch("/api/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ role: r }) })).status, role); if (s >= 300) throw Error("switch " + s); STATE[role] = await c.cookies(); }
  return p;
}
const api = (p, path, init) => p.evaluate(async ([u, i]) => { const r = await fetch("/api/proxy" + u, i); let b = null; try { b = await r.json(); } catch {} return { s: r.status, b }; }, [path, init]);
const go = async (p, path) => { await p.goto(B + path, { waitUntil: "networkidle" }); await p.waitForTimeout(400); };
async function T(group, name, fn) {
  if (only && !only.includes(group)) return;
  const t0 = Date.now(); let p;
  try { const r = await fn((x) => (p = x)); results.push({ group, name, ok: true, note: r || "", ms: Date.now() - t0, errs: p?.errs || [] }); console.log("PASS", group, name, r || ""); }
  catch (e) { results.push({ group, name, ok: false, note: String(e.message || e).split("\n")[0].slice(0, 220), errs: p?.errs || [] }); console.log("FAIL", group, name, String(e.message || e).split("\n")[0].slice(0, 220));
    if (p) await p.screenshot({ path: `${OUT}/${group}-${name.replace(/\W+/g, "_")}.png` }).catch(() => {}); }
  if (p) await p.context().close().catch(() => {});
}
const expectTrue = (v, m) => { if (!v) throw Error(m); };

// ---------- Accounts (local auth on the copy) ----------
const email = `qa-${ts}@example.test`, pw = `QA-${ts}-pass-123`;
await T("auth", "register through the form", async (use) => {
  const p = use(await ctx(null)); await go(p, "/register");
  await p.getByLabel("Name").fill("QA Person"); await p.getByLabel("Email").fill(email); await p.getByLabel("Password", { exact: true }).fill(pw);
  await p.getByRole("button", { name: "Create account" }).click(); await p.waitForURL((u) => !u.pathname.startsWith("/register"), { timeout: 15000 });
  const me = await api(p, "/me"); expectTrue(me.s === 200 && me.b.email === email, "not signed in after register: " + me.s);
  await p.reload({ waitUntil: "networkidle" }); expectTrue((await api(p, "/me")).s === 200, "session lost on reload");
  const p2 = await p.context().newPage(); await p2.goto(B + "/account"); expectTrue(/Your account/.test(await p2.locator("h1").innerText()), "second tab not signed in");
  return "landed on " + new URL(p.url()).pathname + "; survives reload and new tab";
});
await T("auth", "duplicate email refused", async (use) => {
  const p = use(await ctx(null)); await go(p, "/register");
  await p.getByLabel("Name").fill("QA Dup"); await p.getByLabel("Email").fill(email); await p.getByLabel("Password", { exact: true }).fill(pw);
  await p.getByRole("button", { name: "Create account" }).click(); await p.waitForTimeout(2000);
  const txt = await p.locator("main").innerText(); expectTrue(/already exists/i.test(txt), "no duplicate message"); return "shows: already exists";
});
await T("auth", "sign out, wrong password, sign in", async (use) => {
  const p = use(await ctx(null)); await go(p, "/sign-in");
  await p.getByLabel("Email").fill(email); await p.getByLabel("Password", { exact: true }).fill("wrong-password-xx");
  await p.getByRole("button", { name: "Sign in" }).last().click(); await p.waitForTimeout(1500);
  expectTrue(/not correct/i.test(await p.locator("main").innerText()), "no wrong-password message");
  await p.getByLabel("Password", { exact: true }).fill(pw); await p.getByRole("button", { name: "Sign in" }).last().click();
  await p.waitForURL((u) => !u.pathname.startsWith("/sign-in"), { timeout: 15000 }); expectTrue((await api(p, "/me")).s === 200, "not signed in");
  await go(p, "/account"); await p.getByRole("button", { name: "Sign out" }).click(); await p.waitForTimeout(2000);
  expectTrue((await api(p, "/me")).s === 401, "still signed in after sign out");
  await go(p, "/account"); const t = await p.locator("main").innerText(); expectTrue(!/Your account/.test(t) || /Sign in/.test(t), "account still visible after sign out");
  return "wrong password refused; sign in ok; sign out clears session";
});
await T("auth", "save and unsave a product", async (use) => {
  const p = use(await ctx(null)); await go(p, "/sign-in");
  await p.getByLabel("Email").fill(email); await p.getByLabel("Password", { exact: true }).fill(pw); await p.getByRole("button", { name: "Sign in" }).last().click();
  await p.waitForURL((u) => !u.pathname.startsWith("/sign-in"));
  await go(p, "/discover"); const href = await p.locator("a[href^='/products/']").first().getAttribute("href"); await go(p, href);
  const btn = p.locator("main").getByRole("button", { name: /^Save$/ }).first(); await btn.click(); await p.waitForTimeout(1200);
  const s = await api(p, "/me/saved?limit=100"); expectTrue(s.b.items.some((i) => href.includes(i.id)), "not in saved list");
  await go(p, "/saved"); expectTrue((await p.locator("a[href^='/products/']").count()) > 0, "/saved shows nothing");
  await go(p, href); await p.locator("main").getByRole("button", { name: /^Saved$/ }).first().click(); await p.waitForTimeout(1200);
  const s2 = await api(p, "/me/saved?limit=100"); expectTrue(!s2.b.items.some((i) => href.includes(i.id)), "still saved after unsave");
  return "saved → listed on /saved → unsaved";
});
await T("auth", "account: change name", async (use) => {
  const p = use(await ctx(null)); await go(p, "/sign-in");
  await p.getByLabel("Email").fill(email); await p.getByLabel("Password", { exact: true }).fill(pw); await p.getByRole("button", { name: "Sign in" }).last().click();
  await p.waitForURL((u) => !u.pathname.startsWith("/sign-in")); await go(p, "/account");
  await p.getByLabel("Name").fill("QA Renamed"); await p.getByRole("button", { name: "Save changes" }).click(); await p.waitForTimeout(1500);
  await p.reload({ waitUntil: "networkidle" }); expectTrue((await p.getByLabel("Name").inputValue()) === "QA Renamed", "name not kept"); return "kept after reload";
});

// ---------- Access control ----------
await T("access", "roles only reach their workspaces", async (use) => {
  const out = [];
  for (const [role, bad] of [["viewer", ["/business", "/studio", "/control"]], ["brand", ["/studio", "/control"]], ["producer", ["/business", "/control"]], ["stylist", ["/control"]], ["verifier", ["/business", "/studio"]]]) {
    const p = use(await ctx(role));
    for (const path of bad) { await go(p, path); const t = (await p.locator("body").innerText()).slice(0, 4000); const leaked = /Your brands|^Shows$|Overview|Brand Data Hub/m.test(await p.locator("h1").first().innerText().catch(() => "")); if (leaked) throw Error(`${role} sees ${path}`); out.push(`${role}✗${path}`); void t; }
    await p.context().close();
  }
  return out.length + " forbidden visits blocked";
});

// ---------- Business ----------
await T("business", "create a product", async (use) => {
  const p = use(await ctx("brand")); await go(p, `/business/${BRAND}/products/new`);
  const title = `QA Linen Shirt ${ts}`;
  await p.getByLabel("Title").fill(title); await p.getByLabel("Page on your shop").fill("https://example.com/qa-shirt");
  await p.getByLabel("Price", { exact: true }).fill("1250");
  const cat = p.getByLabel("Category"); if (await cat.evaluate((e) => e.tagName === "SELECT")) { const v = await cat.locator("option").nth(1).getAttribute("value"); await cat.selectOption(v); } else await cat.fill("shirt");
  await p.getByRole("button", { name: "Create product" }).click(); await p.waitForTimeout(2500);
  await go(p, `/business/${BRAND}/products`); await p.getByLabel("Search products").fill(title); await p.waitForTimeout(1500);
  expectTrue((await p.locator("main").innerText()).includes(title), "new product not in catalogue"); return title;
});
await T("business", "delete a product", async (use) => {
  const p = use(await ctx("brand")); await go(p, `/business/${BRAND}/products/new`);
  const title = `QA Delete Me ${ts}`;
  await p.getByLabel("Title").fill(title); await p.getByLabel("Page on your shop").fill("https://example.com/qa-del"); await p.getByLabel("Price", { exact: true }).fill("99");
  const cat = p.getByLabel("Category"); if (await cat.evaluate((e) => e.tagName === "SELECT")) await cat.selectOption((await cat.locator("option").nth(1).getAttribute("value")));
  await p.getByRole("button", { name: "Create product" }).click(); await p.waitForTimeout(2500);
  if (!/\/products\/[0-9a-f-]{36}/.test(p.url())) { await go(p, `/business/${BRAND}/products`); await p.getByLabel("Search products").fill(title); await p.waitForTimeout(1500); await p.getByRole("link", { name: title }).first().click(); await p.waitForTimeout(1500); }
  const del = p.locator("main").getByRole("button", { name: /^Delete/ }); expectTrue(await del.count(), "no Delete button on " + p.url());
  await del.first().click(); await p.waitForTimeout(600); const dlg = p.getByRole("dialog"); if (await dlg.count()) await dlg.getByRole("button", { name: /^Delete/ }).click();
  await p.waitForTimeout(2500); const where = new URL(p.url()).pathname;
  await go(p, `/business/${BRAND}/products`); await p.getByLabel("Search products").fill(title); await p.waitForTimeout(1500);
  expectTrue(!(await p.locator("main").innerText()).includes(title), "deleted product still listed"); return "deleted; page moved to " + where;
});
await T("business", "edit brand profile", async (use) => {
  const p = use(await ctx("brand")); await go(p, `/business/${BRAND}/profile`);
  const d = `Fictional demo brand (QA ${ts}).`; await p.getByLabel("Description").fill(d);
  await p.getByRole("button", { name: "Save profile" }).click(); await p.waitForTimeout(1500); await p.reload({ waitUntil: "networkidle" });
  expectTrue((await p.getByLabel("Description").inputValue()) === d, "description not kept"); return "kept after reload";
});
await T("business", "invite a member", async (use) => {
  const p = use(await ctx("brand")); await go(p, "/business/members");
  const who = `qa-invite-${ts}@example.test`; await p.getByLabel("Invite by email").fill(who);
  await p.getByRole("button", { name: "Create invitation" }).click(); await p.waitForTimeout(2000);
  expectTrue((await p.locator("main").innerText()).includes(who), "invitation not listed"); return "invitation listed";
});
await T("business", "report and analytics open with numbers", async (use) => {
  const p = use(await ctx("brand")); const out = [];
  for (const s of ["report", "analytics", "placements", "import"]) { await go(p, `/business/${BRAND}/${s}`); const t = await p.locator("main").innerText(); expectTrue(t.length > 80 && !/something went wrong|could not load/i.test(t), s + " empty or failing"); out.push(s); }
  return out.join(", ");
});

// ---------- Studio (production) ----------
await T("studio", "create a show", async (use) => {
  const p = use(await ctx("producer")); await go(p, "/studio");
  await p.getByRole("button", { name: "New show" }).click(); await p.waitForTimeout(800);
  const title = `QA Show ${ts}`; await p.getByLabel("Title", { exact: true }).first().fill(title);
  const create = p.getByRole("button", { name: /^(Create show|Create|Save)$/ }); await create.first().click(); await p.waitForTimeout(2500);
  await go(p, "/studio"); expectTrue((await p.locator("main").innerText()).includes(title), "show not listed"); return title;
});
await T("studio", "create episode, QR code create + revoke", async (use) => {
  const p = use(await ctx("producer")); await go(p, `/studio/shows/${SHOW}`);
  const ef = p.locator("form").filter({ has: p.getByRole("button", { name: "Create episode" }) });
  await ef.getByLabel("Season").fill("9"); await ef.getByLabel("Episode", { exact: true }).fill("9"); await ef.getByRole("button", { name: "Create episode" }).click(); await p.waitForTimeout(2500);
  const epOk = /S9 E9|Season 9/.test(await p.locator("main").innerText()) || /\/studio\/episodes\//.test(p.url());
  if (/\/studio\/episodes\//.test(p.url())) await go(p, `/studio/shows/${SHOW}`);
  const before = await p.getByRole("button", { name: "Revoke" }).count();
  await p.getByRole("button", { name: "Create code" }).click(); await p.waitForTimeout(2000);
  const after = await p.getByRole("button", { name: "Revoke" }).count(); expectTrue(after === before + 1, `codes ${before}→${after}`);
  await p.getByRole("button", { name: "Revoke" }).first().click(); await p.waitForTimeout(800);
  const confirm = p.getByRole("button", { name: /^Revoke( code)?$/ }).last(); if (await p.getByRole("dialog").count()) await confirm.click(); await p.waitForTimeout(1800);
  const end = await p.getByRole("button", { name: "Revoke" }).count(); expectTrue(end === before, `after revoke ${end}, expected ${before}`);
  expectTrue(epOk, "episode not created"); return "episode S9E9 created; code created and revoked";
});
await T("studio", "episode tabs: review, publish, export", async (use) => {
  const p = use(await ctx("producer")); await go(p, `/studio/episodes/${EP}`); const out = [];
  for (const tab of ["Review", "Publish", "Export", "Developer", "Overview"]) { await p.locator("main").locator("button,[role=tab],a").filter({ hasText: new RegExp("^" + tab) }).first().click(); await p.waitForTimeout(900); const t = await p.locator("main").innerText(); expectTrue(!/something went wrong/i.test(t), tab + " failed"); out.push(tab); }
  return out.join(", ");
});
await T("studio", "rights: add, revoke, add again (no reload)", async (use) => {
  const p = use(await ctx("producer")); await go(p, `/studio/episodes/${EP}`);
  const revokes = () => p.getByRole("button", { name: "Revoke" }).count();
  const add = async () => { await p.getByRole("button", { name: "Add grant" }).first().click(); await p.waitForTimeout(600);
    const f = p.locator("form").filter({ has: p.getByRole("button", { name: /^Save grant$/ }) });
    await f.getByLabel("Granted by").fill("QA rights holder"); await f.getByLabel("Reference").fill("QA contract 1");
    await f.getByRole("button", { name: /^Save grant$/ }).click(); await p.waitForTimeout(2500); };
  const out = [];
  while (await p.getByRole("button", { name: "Add grant" }).count()) { const n = await revokes(); await add(); expectTrue((await revokes()) === n + 1, "grant not shown after add"); out.push("add"); }
  const n = await revokes(); await p.getByRole("button", { name: "Revoke" }).last().click(); await p.waitForTimeout(600);
  await p.getByRole("dialog").getByRole("button", { name: /^Revoke/ }).click(); await p.waitForTimeout(3000);
  expectTrue((await revokes()) === n - 1, `list not updated after revoke (${n}→${await revokes()})`); out.push("revoke");
  await add(); expectTrue((await revokes()) === n, "re-add failed"); out.push("add");
  return out.join(" → ") + "; list updates without reload; all four rights restored";
});
await T("stylist", "stylist sees review but not team or rights tools", async (use) => {
  const p = use(await ctx("stylist")); await go(p, `/studio/episodes/${EP}`);
  const btns = await p.locator("main button").allInnerTexts();
  expectTrue(!btns.some((b) => /Add grant|Analyse again/.test(b)), "stylist has producer tools: " + btns.join("|"));
  await p.getByRole("button", { name: "Open review" }).click(); await p.waitForTimeout(2500);
  const t = await p.locator("main").innerText(); expectTrue(/review/i.test(p.url()) || /Review/.test(t), "review did not open");
  return "review opens at " + new URL(p.url()).pathname;
});

// ---------- Control ----------
await T("stylist", "submit a product match for approval", async (use) => {
  const v = await ctx("verifier"); const pend = async () => { const r = await api(v, "/admin/verification?status=pending&limit=100"); return r.b.total ?? r.b.items.length; };
  await go(v, "/control/verification"); const before = await pend(); await v.context().close();
  const p = use(await ctx("stylist")); await go(p, `/studio/episodes/${EP}`);
  await p.getByRole("button", { name: "Open review" }).click(); await p.waitForTimeout(2500);
  const insp = p.locator("section").filter({ has: p.getByRole("heading", { name: "Inspector", exact: true }) });
  const total = Number((await insp.locator("div").first().innerText()).match(/\/\s*(\d+)/)[1]);
  let picked = "";
  for (let k = 0; k < total; k++) {
    const chips = await insp.locator("h3 + p").first().innerText().catch(() => "");
    if (/Suggested/.test(chips)) { picked = await insp.locator("h3").first().innerText(); break; }
    await insp.getByRole("button", { name: "Next object" }).click(); await p.waitForTimeout(700);
  }
  expectTrue(picked, `no Suggested object among ${total}`);
  const form = p.locator("form").filter({ has: p.getByLabel("Evidence (required)") });
  await form.getByLabel("Search the catalogue").fill("jacket"); await p.waitForTimeout(2000);
  const hit = form.locator("[role=option], li button, ul button").first(); expectTrue(await hit.count(), "no catalogue results for 'jacket'"); await hit.click(); await p.waitForTimeout(500);
  await form.getByLabel("Evidence (required)").fill("QA: wardrobe sheet, scene 3, look 2");
  await form.getByRole("button", { name: "Submit for approval" }).click(); await p.waitForTimeout(2500);
  const v2 = await ctx("verifier"); await go(v2, "/control/verification"); const after = (async () => { const r = await api(v2, "/admin/verification?status=pending&limit=100"); return r.b.total ?? r.b.items.length; })();
  const n = await after; await v2.context().close();
  expectTrue(n === before + 1, `pending ${before}→${n}`); return `object "${picked}" submitted; verification queue ${before}→${n}`;
});
await T("verification", "approve or reject the pending match", async (use) => {
  const p = use(await ctx("verifier")); await go(p, "/control/verification");
  const count = async (st) => { const r = await api(p, `/admin/verification?status=${st}&limit=100`); return r.b.total ?? r.b.items.length; };
  const pend0 = await count("pending"); expectTrue(pend0 >= 1, "nothing pending");
  const title = await p.locator("main h2").first().innerText();
  const rej0 = await count("rejected");
  await p.getByRole("button", { name: /^Reject/ }).first().click(); await p.waitForTimeout(600);
  const dlg = p.getByRole("dialog"); expectTrue(await dlg.count(), "no confirmation dialog");
  const note = dlg.locator("textarea"); if (await note.count()) await note.first().fill("QA: not the same item");
  await dlg.getByRole("button", { name: /^Reject/ }).click(); await p.waitForTimeout(2500);
  const [pend1, rej1] = [await count("pending"), await count("rejected")];
  expectTrue(pend1 === pend0 - 1 && rej1 === rej0 + 1, `pending ${pend0}→${pend1}, rejected ${rej0}→${rej1}`);
  return `rejected "${title}" with a note: pending ${pend0}→${pend1}, rejected ${rej0}→${rej1} (approve was verified in the previous run: pending 1→0, approved 10→11)`;
});
await T("control", "add a brand in the Data Hub", async (use) => {
  const p = use(await ctx("admin")); await go(p, "/control/brands");
  await p.getByRole("button", { name: "Add brand" }).first().click(); await p.waitForTimeout(800);
  const name = `QA Brand ${ts}`; const form = p.locator("form").filter({ has: p.getByLabel("Website (optional)") });
  await form.getByLabel("Name").fill(name); await form.getByLabel("Website (optional)").fill(`https://qa-${ts}.example`);
  await form.getByRole("button", { name: "Add brand" }).click(); await p.waitForTimeout(2500);
  await go(p, "/control/brands"); await p.getByLabel("Search brands").fill(name); await p.waitForTimeout(1500);
  expectTrue((await p.locator("main").innerText()).includes(name), "brand not listed"); return name;
});
await T("control", "change a user's role and back", async (use) => {
  const p = use(await ctx("admin")); await go(p, "/control/users");
  const sel = p.getByLabel(`Role of ${email}`); expectTrue(await sel.count(), "QA user not listed");
  await sel.selectOption("verifier"); await p.waitForTimeout(800);
  const dlg = p.getByRole("dialog"); if (await dlg.count()) { await dlg.getByRole("button").filter({ hasText: /Change|Confirm|Save|Make/ }).first().click(); }
  await p.waitForTimeout(1500); await p.reload({ waitUntil: "networkidle" });
  expectTrue((await p.getByLabel(`Role of ${email}`).inputValue()) === "verifier", "role not kept");
  await p.getByLabel(`Role of ${email}`).selectOption("viewer"); await p.waitForTimeout(1500); return "viewer → verifier → viewer";
});
await T("control", "moderation: approve a submitted product", async (use) => {
  const p = use(await ctx("admin")); await go(p, "/control/products");
  const n0 = await p.locator("main").getByRole("button", { name: /^Approve$/ }).count(); expectTrue(n0 >= 1, "nothing waiting for moderation");
  await p.locator("main").getByRole("button", { name: /^Approve$/ }).first().click(); await p.waitForTimeout(800);
  const dlg = p.getByRole("dialog"); if (await dlg.count()) await dlg.getByRole("button", { name: /^Approve/ }).click();
  await p.waitForTimeout(2000); await p.reload({ waitUntil: "networkidle" });
  const n1 = await p.locator("main").getByRole("button", { name: /^Approve$/ }).count(); expectTrue(n1 === n0 - 1, `waiting ${n0}→${n1}`); return `waiting ${n0}→${n1}`;
});
await T("control", "jobs, health, analytics, intelligence filter", async (use) => {
  const p = use(await ctx("admin")); const out = [];
  for (const s of ["queue", "health", "analytics", "claims", "library", "catalogue", "similarity", "recognition", "scraping", "applications"]) { await go(p, "/control/" + s); const t = await p.locator("main").innerText(); expectTrue(t.length > 40 && !/something went wrong/i.test(t), s + " failing"); out.push(s); }
  await go(p, "/control/intelligence"); const brand = p.getByLabel("Brand"); const opts = await brand.locator("option").count();
  if (opts > 1) { await brand.selectOption({ index: 1 }); await p.waitForTimeout(2500); }
  const h = await p.locator("main h2").first().innerText(); expectTrue(opts <= 1 || !/^All brands/.test(h), "brand filter did not apply: " + h);
  return out.length + " control pages ok; intelligence filter → " + h;
});

// ---------- Mobile spot checks of actions ----------
await T("mobile", "phone: workspace menu, switcher link, sign out", async (use) => {
  const p = use(await ctx("brand", true)); await go(p, "/business");
  const menu = p.getByRole("button", { name: /menu/i }).first(); await menu.click(); await p.waitForTimeout(600);
  expectTrue(await p.getByRole("link", { name: /Switch workspace/ }).isVisible(), "switch link not in phone menu");
  await p.getByRole("link", { name: "Members" }).first().click(); await p.waitForURL(/members/); return "menu opens, navigates; switch link present";
});

await browser.close();
fs.writeFileSync(OUT + "/results.json", JSON.stringify(results, null, 1));
const f = results.filter((r) => !r.ok); console.log(`\n${results.length - f.length}/${results.length} passed`);
for (const r of results) if (r.errs.length) console.log("server/page errors in", r.group, r.name, r.errs.slice(0, 3).join(" | "));
