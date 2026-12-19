import * as L from "./acceptance-lib.mjs";
const EP = "d5aaca35-a7ce-41a7-a4e0-fbe40b75ad53";
const b = await L.launch(); const p = await (await L.ctx(b)).newPage();
await L.signIn(p, "admin@sceneseen.test", L.pw("admin@sceneseen.test"));
await p.goto(L.BASE + "/studio/publishing?episode=" + EP); await p.waitForTimeout(4000);
const t = L.timer();
await p.getByRole("button", { name: /^Publish( new version)?$/ }).click(); await p.waitForTimeout(2000);
await L.shot(p, "C20-publish-dialog", false);
const dlg = p.getByRole("dialog"); if (await dlg.count()) { console.log("dialog:", (await dlg.innerText()).replace(/\n+/g, " | ")); await dlg.getByRole("button", { name: /^Publish/ }).last().click(); }
await p.waitForTimeout(4000);
console.log(t(), (await p.locator("main").innerText()).replace(/\n+/g, " | ").slice(300, 1100));
await L.shot(p, "C21-published");
await b.close();
