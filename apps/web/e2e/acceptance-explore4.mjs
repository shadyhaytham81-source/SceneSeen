import * as L from "./acceptance-lib.mjs";
const [, , who, url, ...clicks] = process.argv;
const b = await L.launch(); const c = await L.ctx(b); const p = await c.newPage();
await L.signIn(p, who, L.pw(who));
await p.goto(L.BASE + url); await p.waitForTimeout(3000);
for (const k of clicks) { await p.getByText(k).first().click(); await p.waitForTimeout(1200); }
console.log((await p.locator("main").innerText()).split("Recent runs")[1]?.slice(0, 2500));
await b.close();
