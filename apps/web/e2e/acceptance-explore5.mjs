import * as L from "./acceptance-lib.mjs";
const b = await L.launch(); const p = await (await L.ctx(b)).newPage();
await L.signIn(p, "admin@sceneseen.test", L.pw("admin@sceneseen.test"));
await p.goto(L.BASE + "/studio/upload"); await p.waitForTimeout(3000);
console.log((await p.locator("main").innerText()).replace(/\n+/g," | "));
const sels = await p.locator("main select").evaluateAll(s => s.map(x => [...x.options].map(o => o.text)));
console.log(JSON.stringify(sels));
await b.close();
