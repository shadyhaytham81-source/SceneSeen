import * as L from "./acceptance-lib.mjs";
const slug = process.argv[2], pick = process.argv[3] || "Kanaba Field Jacket", tag = process.argv[4] || "kanaba";
const b = await L.launch(); const c = await L.ctx(b, true); const p = await c.newPage();
await L.signIn(p, "viewer@sceneseen.test", L.pw("viewer@sceneseen.test"));
await p.goto(L.BASE + "/brands/" + slug); await p.waitForTimeout(5000);
await L.shot(p, `D04-${tag}-brand-page`);
console.log((await p.locator("main").innerText()).replace(/\n+/g, " | ").slice(0, 500));
await p.waitForTimeout(2500); // let impressions flush (visible >= 1 s)
await p.getByText(pick).first().click(); await p.waitForTimeout(5000);
L.log("D product page", p.url().replace(L.BASE, ""));
await L.shot(p, `D05-${tag}-product-page`);
console.log((await p.locator("main").innerText()).replace(/\n+/g, " | ").slice(0, 700));
const imgs = await p.locator("main img").evaluateAll(a => a.map(i => [i.naturalWidth, i.src.slice(-40)])); console.log("imgs", JSON.stringify(imgs.slice(0, 4)));
const save = p.getByRole("button", { name: /save/i }).first(); await save.click(); await p.waitForTimeout(2500);
await L.shot(p, `D06-${tag}-saved`);
console.log("save btn now:", await p.getByRole("button", { name: /save|saved|unsave/i }).first().innerText());
const shop = p.getByRole("link", { name: /shop|store|buy/i }).first(); const href = await shop.getAttribute("href"); console.log("shop href", href);
const r = await p.request.get(new URL(href, L.BASE).toString(), { maxRedirects: 0 }); L.log("D shop redirect", r.status(), "->", r.headers()["location"]);
await b.close();
