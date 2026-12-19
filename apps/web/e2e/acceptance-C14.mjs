import * as L from "./acceptance-lib.mjs";
const EP = "d5aaca35-a7ce-41a7-a4e0-fbe40b75ad53";
const b = await L.launch(); const p = await (await L.ctx(b)).newPage();
await L.signIn(p, "admin@sceneseen.test", L.pw("admin@sceneseen.test"));
await p.goto(L.BASE + "/studio/review?episode=" + EP); await p.waitForTimeout(4500);
const t = L.timer();
const rows = p.locator("main button").filter({ hasText: /· ×\d/ });
const cnt = await rows.count(); console.log("rows", cnt);
for (let n = 0; n < cnt; n++) {
  await rows.nth(n).click(); await p.waitForTimeout(900);
  const cb = p.getByRole("button", { name: /^Confirm/ }).first();
  if (await cb.isEnabled()) { await cb.click(); await p.waitForTimeout(1500); }
}
console.log("review:", (await p.locator("main").innerText()).match(/(Needs review|Confirmed)[^\n]*/g));
L.log("C confirm objects", t());
await L.shot(p, "C24-objects-confirmed");
await p.goto(L.BASE + "/studio/library/episodes/" + EP); await p.waitForTimeout(3500);
await p.getByRole("button", { name: "Refresh similar products" }).click(); await p.waitForTimeout(8000);
console.log((await p.locator("main").innerText()).replace(/\n+/g, " | ").slice(150, 700));
await b.close();
