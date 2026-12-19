import * as L from "./acceptance-lib.mjs";
const b = await L.launch(); const c = await L.ctx(b, true); const p = await c.newPage();
await L.signIn(p, "viewer@sceneseen.test", L.pw("viewer@sceneseen.test"));
for (const u of process.argv.slice(2)) {
await p.goto(L.BASE + u); await p.waitForTimeout(5000);
await L.shot(p, "D03-" + u.replace(/\W+/g, "_").slice(0, 40));
console.log(u, (await p.locator("main").innerText()).replace(/\n+/g, " | ").slice(0, 1500));
console.log(JSON.stringify((await L.dump(p, "main")).links.filter(l => /products|brands/.test(l)).slice(0, 15)));
}
await b.close();
