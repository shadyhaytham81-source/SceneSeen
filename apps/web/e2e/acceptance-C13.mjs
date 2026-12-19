import * as L from "./acceptance-lib.mjs";
const S = "/private/tmp/claude-501/s/053083871445/scratchpad/";
const b = await L.launch(); const p = await (await L.ctx(b)).newPage();
await L.signIn(p, "admin@sceneseen.test", L.pw("admin@sceneseen.test"));
for (const [name, f] of [["office-frame", "office_frame.jpg"], ["sintel-frame", "sintel_frame.jpg"]]) {
  await p.goto(L.BASE + "/studio/recognition"); await p.waitForTimeout(3000);
  await p.locator("input[type=file]").first().setInputFiles(S + f); await p.waitForTimeout(800);
  const t = L.timer(); await p.getByRole("button", { name: "Run recognition" }).click();
  await p.waitForFunction(() => !/Choose a photo and run it/.test(document.querySelector("main").innerText) , null, { timeout: 60000 });
  await p.waitForTimeout(2500); const el = t();
  L.log("C recognition", name, "ui latency", el);
  await L.shot(p, "C23-recognition-" + name);
  const tx = await p.locator("main").innerText(); const i = tx.indexOf("Run recognition"); console.log("== " + name + "\n" + tx.slice(i, i + 1400).replace(/\n+/g, " | "));
}
await b.close();
