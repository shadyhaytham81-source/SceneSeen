// read-only GET evidence through the signed-in browser session: node acceptance-api.mjs <email> <path> [jq-ish field list]
import * as L from "./acceptance-lib.mjs";
const [, , who, path] = process.argv;
const b = await L.launch(); const p = await (await L.ctx(b)).newPage();
await L.signIn(p, who, L.pw(who));
const r = await p.request.get(L.BASE + "/api/proxy" + path); console.log(r.status()); console.log((await r.text()).slice(0, +process.env.N || 1500));
await b.close();
