import * as L from "./acceptance-lib.mjs";
const [, , who, url, name] = process.argv;
const b = await L.launch(); const c = await L.ctx(b); const p = await c.newPage();
await L.signIn(p, who, L.pw(who));
await p.goto(L.BASE + url); await p.waitForTimeout(3500);
console.log((await p.locator("main").innerText()).slice(0, 2500));
console.log(JSON.stringify(await L.dump(p, "main"), null, 1).replace(/.*-> \/(control|business|studio)\/.*\n/g,"").slice(0, 2500));
if (name) await L.shot(p, name);
await b.close();
