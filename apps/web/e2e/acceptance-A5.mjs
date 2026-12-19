import * as L from "./acceptance-lib.mjs";
const b = await L.launch(); const c = await L.ctx(b); const p = await c.newPage();
await L.signIn(p, "admin@sceneseen.test", L.pw("admin@sceneseen.test"));
await p.goto(L.BASE + "/control/catalogue"); await p.waitForTimeout(4000);
await p.locator("main select").first().selectOption({ label: "IN YOUR SHOE" }); await p.waitForTimeout(3500);
const tail = async () => { const t = await p.locator("main").innerText(); return t.slice(-260).replace(/\n+/g, " | "); };
console.log("all:", await tail());
const d = await L.dump(p, "main"); console.log(d.buttons.join(" / "));
for (const [i, label] of [[4, "Ready"], [4, "Waiting"], [4, "Failed"], [4, "No image"], [4, "Any"]]) { await p.locator("main select").nth(i).selectOption({ label }); await p.waitForTimeout(2500); console.log("VS", label, await tail()); }
await b.close();
