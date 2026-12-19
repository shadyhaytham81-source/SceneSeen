import * as L from "./acceptance-lib.mjs";
const b = await L.launch(); const p = await (await L.ctx(b)).newPage();
await L.signIn(p, "admin@sceneseen.test", L.pw("admin@sceneseen.test"));
await p.goto(L.BASE + "/control/applications"); await p.waitForTimeout(3500);
const t = L.timer();
await p.getByRole("button", { name: /Approve/ }).first().click(); await p.waitForTimeout(1500);
await L.shot(p, "B07-approve-dialog", false);
const dlg = p.getByRole("dialog");
if (await dlg.count()) { console.log("dlg:", (await dlg.innerText()).replace(/\n+/g, " | ").slice(0,300)); const ta = dlg.locator("textarea, input[type=text], input:not([type])"); if (await ta.count()) await ta.first().fill("QA acceptance run: fictional brand"); await dlg.getByRole("button", { name: /Approve/ }).last().click(); }
await p.waitForTimeout(3500);
L.log("B approve", t());
await L.shot(p, "B08-approved");
console.log((await p.locator("main").innerText()).replace(/\n+/g, " | ").slice(0, 600));
await b.close();
