// Evidence: does the site become interactive (React hydrates) on the LAN host vs localhost?
import * as L from "./acceptance-lib.mjs";
const b = await L.launch();
for (const base of ["http://192.168.100.5:3000", "http://localhost:3000"]) {
  const p = await (await L.ctx(b)).newPage();
  const bad = []; p.on("response", (r) => { if (r.status() >= 400) bad.push(r.status() + " " + r.url().replace(base, "")); });
  p.on("console", (m) => { if (/hmr|blocked|cross-origin/i.test(m.text()) && m.type() === "error") bad.push("console: " + m.text().slice(0, 140)); });
  await p.goto(base + "/sign-in"); await p.waitForTimeout(8000);
  const n = await p.evaluate(() => [...document.querySelectorAll("form,input,button")].filter((e) => Object.keys(e).some((k) => k.startsWith("__react"))).length);
  L.log(`hydration ${base}/sign-in: interactive form/input/button elements with React props = ${n}; issues=${JSON.stringify(bad.slice(0, 4))}`);
  await L.shot(p, "A0-hydration-" + (base.includes("192") ? "lan-ip" : "localhost"), false);
}
await b.close();
