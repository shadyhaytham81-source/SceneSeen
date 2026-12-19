import * as L from "./acceptance-lib.mjs";
const EP = "d5aaca35-a7ce-41a7-a4e0-fbe40b75ad53";
const b = await L.launch(); const p = await (await L.ctx(b)).newPage();
await L.signIn(p, "admin@sceneseen.test", L.pw("admin@sceneseen.test"));
await p.goto(L.BASE + "/studio/library/episodes/" + EP); await p.waitForTimeout(3500);
await p.getByRole("button", { name: "Add grant" }).nth(1).click(); await p.waitForTimeout(1000);
const m = p.locator("main");
await m.locator("input:visible:not([type=file]):not([type=date])").nth(0).fill("QA fictional rights holder");
await m.locator("input:visible:not([type=file]):not([type=date])").nth(1).fill("ACC-2026-12-04-OFFICE-HOUR-PUBLISH");
await m.getByRole("button", { name: "Save grant" }).click(); //
await p.waitForTimeout(2500);
await L.shot(p, "C18-publish-grant-saved");
const t = await m.innerText(); console.log(t.slice(t.indexOf("Retain")).replace(/\n+/g, " | ").slice(0, 700));
await b.close();
