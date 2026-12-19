import * as L from "./acceptance-lib.mjs";
const [, , who, url, tag] = process.argv;
const b = await L.launch(); const p = await (await L.ctx(b)).newPage();
await L.signIn(p, who, L.pw(who));
await p.goto(L.BASE + url); await p.waitForTimeout(5000);
const t = await p.locator("main").innerText();
console.log(tag, "| final url", p.url().replace(L.BASE, ""), "|", t.replace(/\n+/g, " ").match(/Totals.*?Product views \d+ .*?Saves \d+.*?(Store clicks|Shop clicks)[^|]{0,40}\d+/)?.[0]?.slice(0,400) || t.replace(/\n+/g," | ").slice(-700));
console.log(await p.locator("main select").evaluateAll(s => s.map(x => [...x.options].map(o => o.text).join(",").slice(0,160))));
await b.close();
