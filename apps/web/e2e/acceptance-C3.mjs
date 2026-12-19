import * as L from "./acceptance-lib.mjs";
const b = await L.launch(); const p = await (await L.ctx(b)).newPage();
await L.signIn(p, "admin@sceneseen.test", L.pw("admin@sceneseen.test"));
await p.goto(L.BASE + "/studio"); await p.waitForTimeout(3000);
await p.getByText("The Office Hour").first().click(); await p.waitForTimeout(3000);
console.log(p.url()); console.log((await p.locator("main").innerText()).replace(/\n+/g," | ").slice(0,900));
console.log(JSON.stringify((await L.dump(p,"main")).links.filter(l=>/studio\//.test(l))));
await L.shot(p, "C06-show-page");
await b.close();
