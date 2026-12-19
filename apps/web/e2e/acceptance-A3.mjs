import * as L from "./acceptance-lib.mjs";
const BRAND = "2b79e83c-ea12-4d66-b92e-7fb9d2ba7336";
const file = process.argv[2];
const b = await L.launch(); const c = await L.ctx(b); const p = await c.newPage();
await L.signIn(p, "admin@sceneseen.test", L.pw("admin@sceneseen.test"));
await p.goto(L.BASE + "/control/brands/" + BRAND); await p.waitForTimeout(3000);
const t = L.timer();
const [fc] = await Promise.all([p.waitForEvent("filechooser"), p.getByRole("button", { name: "Upload JSON" }).click()]);
await fc.setFiles(file);
L.log("A upload file chosen", file.split("/").pop());
let last = "";
for (let i = 0; i < 100; i++) {
  await p.waitForTimeout(3000);
  const runs = ((await p.locator("main").innerText()).split("Recent runs")[1] || "").trim().split("\n\n").slice(0, 1).join("");
  const first = runs.replace(/\n+/g, " | ").slice(0, 330);
  if (first !== last) { last = first; L.log("A run state @" + t(), first); if (i % 4 === 0) await L.shot(p, `A07c-F2retest-run-${i}`); }
  if (/took/.test(first) && i > 2) break;
}
await L.shot(p, "A08c-F2retest-final");
console.log((await p.locator("main").innerText()).split("Recent runs")[1]?.slice(0, 1500));
await b.close();
