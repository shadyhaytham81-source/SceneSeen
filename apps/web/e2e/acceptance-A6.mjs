import * as L from "./acceptance-lib.mjs";
const b = await L.launch(); const c = await L.ctx(b); const p = await c.newPage();
await L.signIn(p, "admin@sceneseen.test", L.pw("admin@sceneseen.test"));
await p.goto(L.BASE + "/control/catalogue"); await p.waitForTimeout(4000);
await p.locator("main select").first().selectOption({ label: "IN YOUR SHOE" }); await p.waitForTimeout(3000);
const pub = p.locator("main select").filter({ has: p.locator("option", { hasText: "Waiting for review" }) });
for (const l of ["Any","Published","Waiting for review","Unpublished","Rejected"]) { await pub.selectOption({ label: l }); await p.waitForTimeout(2500);
  const t = await p.locator("main").innerText(); console.log(l, "rows:", (t.match(/\n\tIN YOUR SHOE|IN YOUR SHOE\n\t/g)||[]).length, "|", /No products match/.test(t)?"none":"some", (t.match(/Waiting for review|Published/g)||[]).slice(0,0)); }
await pub.selectOption({ label: "Any" }); await p.waitForTimeout(2500);
await L.shot(p, "A11-catalogue-any");
console.log((await p.locator("main").innerText()).slice(1200,2400).replace(/\n+/g," | "));
await b.close();
