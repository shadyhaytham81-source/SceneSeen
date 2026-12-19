import * as L from "./acceptance-lib.mjs";
const EP = "d5aaca35-a7ce-41a7-a4e0-fbe40b75ad53";
const b = await L.launch(); const p = await (await L.ctx(b)).newPage();
await L.signIn(p, "admin@sceneseen.test", L.pw("admin@sceneseen.test"));
await p.goto(L.BASE + "/studio/review?episode=" + EP); await p.waitForTimeout(4500);
await p.getByText(process.argv[2] || "Eyeglasses").first().click(); await p.waitForTimeout(3500);
const t = await p.locator("main").innerText();
const i = t.indexOf("Similar"); console.log(i, t.slice(Math.max(0, i - 200), i + 1500).replace(/\n+/g, " | "));
await L.shot(p, "C15b-similar-" + (process.argv[2]||"Eyeglasses"));

await b.close();
