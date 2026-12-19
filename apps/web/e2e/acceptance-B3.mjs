import * as L from "./acceptance-lib.mjs";
const E = "qa+brand@sceneseen.test";
const b = await L.launch(); const c = await L.ctx(b); const p = await c.newPage();
await L.signIn(p, E, null);
await p.goto(L.BASE + "/for-brands"); await p.waitForTimeout(3500);
await p.getByLabel("Organisation name").fill("Studio Kanaba");
const t = L.timer();
await p.getByRole("main").getByRole("button", { name: "Apply" }).click(); await p.waitForTimeout(4000);
L.log("B apply", t(), p.url());
await L.shot(p, "B04-applied");
console.log((await p.locator("main").innerText()).replace(/\n+/g, " | ").slice(0, 1200));
for (const u of ["/business", "/business/catalogue", "/business/analytics", "/studio", "/control"]) {
  await p.goto(L.BASE + u); await p.waitForTimeout(3000);
  L.log("B pending visits", u, "->", p.url().replace(L.BASE, ""), "|", (await p.locator("body").innerText()).replace(/\n+/g, " | ").slice(0, 160));
  await L.shot(p, "B05-pending-" + u.replace(/\W+/g, "_"), false);
}
await b.close();
