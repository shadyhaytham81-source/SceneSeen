import * as L from "./acceptance-lib.mjs";
const [, , who, url, ...clicks] = process.argv;
const b = await L.launch(); const c = await L.ctx(b); const p = await c.newPage();
await L.signIn(p, who, L.pw(who));
await p.goto(L.BASE + url); await p.waitForTimeout(2500);
for (const k of clicks) { await p.getByRole("button", { name: k }).first().click(); await p.waitForTimeout(1500); }
const sel = (await p.locator('[role=dialog]').count()) ? "[role=dialog]" : "main";
console.log(JSON.stringify(await L.dump(p, sel), null, 1));
console.log((await p.locator(sel).first().innerText()).slice(0, 1500));
await b.close();
