import * as L from "./acceptance-lib.mjs";
const [, , url, tag] = process.argv;
const b = await L.launch(); const p = await (await L.ctx(b, true)).newPage();
await p.goto(L.BASE + url); await p.waitForTimeout(5500);
const t = await p.locator("main").innerText(); const i = t.indexOf("More like this");
console.log(tag, "->", t.slice(i).replace(/\n+/g, " | ").slice(0, 600));
await L.shot(p, "E-" + tag);
await b.close();
