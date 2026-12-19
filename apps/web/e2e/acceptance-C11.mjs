import * as L from "./acceptance-lib.mjs";
const EP = "d5aaca35-a7ce-41a7-a4e0-fbe40b75ad53";
const b = await L.launch(); const p = await (await L.ctx(b)).newPage();
await L.signIn(p, "admin@sceneseen.test", L.pw("admin@sceneseen.test"));
await p.goto(L.BASE + "/studio/publishing?episode=" + EP); await p.waitForTimeout(4000);
console.log(p.url(), (await p.locator("main").innerText()).replace(/\n+/g, " | ").slice(0, 1800));
await L.shot(p, "C19-publishing-episode");
console.log((await L.dump(p, "main")).buttons.join(" / "));
await b.close();
