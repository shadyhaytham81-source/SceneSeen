import * as L from "./acceptance-lib.mjs";
const S = "/private/tmp/claude-501/s/053083871445/scratchpad/";
const b = await L.launch(); const c = await L.ctx(b, true); const p = await c.newPage();
await L.signIn(p, "viewer@sceneseen.test", L.pw("viewer@sceneseen.test"));
await p.goto(L.BASE + "/scan"); await p.waitForTimeout(3500);
await L.shot(p, "D01-scan-page");
console.log((await p.locator("main").innerText()).replace(/\n+/g, " | ").slice(0, 600));
console.log((await L.dump(p, "main")).buttons.join(" / "), (await L.dump(p, "main")).inputs.join(" / "));
await b.close();
