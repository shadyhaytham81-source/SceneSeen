import * as L from "./acceptance-lib.mjs";
const E = "qa+brand@sceneseen.test";
const b = await L.launch(); const p = await (await L.ctx(b)).newPage();
await L.signIn(p, E, null);
await p.goto(L.BASE + "/for-brands"); await p.waitForTimeout(3500);
console.log((await p.locator("main").innerText()).replace(/\n+/g, " | ").slice(0, 1500));
console.log(await p.locator("main input:visible, main select:visible, main textarea:visible").evaluateAll(a => a.map(x => [x.tagName, x.type, x.closest("label,div")?.innerText?.slice(0, 50).replace(/\n/g," ")])));
await L.shot(p, "B03-for-brands");
await b.close();
