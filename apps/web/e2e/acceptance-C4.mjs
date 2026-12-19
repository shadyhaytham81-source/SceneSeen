import * as L from "./acceptance-lib.mjs";
const EP = "d5aaca35-a7ce-41a7-a4e0-fbe40b75ad53";
const b = await L.launch(); const p = await (await L.ctx(b)).newPage();
await L.signIn(p, "admin@sceneseen.test", L.pw("admin@sceneseen.test"));
await p.goto(L.BASE + "/studio/library/episodes/" + EP); await p.waitForTimeout(3000);
const t = L.timer();
await p.getByRole("button", { name: "Analyse episode" }).click();
L.log("C analyse clicked");
let last = "";
for (let i = 0; i < 150; i++) { await p.waitForTimeout(4000);
  const s = ((await p.locator("main").innerText()).split("Analysis")[1] || "").split("Rights")[0].replace(/\n+/g, " | ").trim().slice(0, 300);
  if (s !== last) { last = s; L.log("C analysis @" + t(), s); if (i % 3 == 0) await L.shot(p, "C08-analysis-" + i, false); }
  if (/Done|Finished|Failed|failed|Complete|scenes/i.test(s) && !/Running|Queued|Waiting/i.test(s) && i > 1) break;
}
await L.shot(p, "C09-analysis-final");
await b.close();
