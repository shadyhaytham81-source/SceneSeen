import * as L from "./acceptance-lib.mjs";
const [, , who, ...paths] = process.argv;
const b = await L.launch(); const c = await L.ctx(b); const p = await c.newPage();
await L.signIn(p, who, L.pw(who));
for (const u of paths) { await p.goto(L.BASE + u); await p.waitForTimeout(2500); console.log(JSON.stringify(await L.dump(p, "body"), null, 1)); }
await b.close();
