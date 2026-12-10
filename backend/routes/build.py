"""GET /build: how far a catalogue build (`python -m sceneseen match-catalogue --build-index`) has got.

Reads data/build_progress.json, written by the build (sceneseen/commercial/build_progress.py). The page refreshes itself
every few seconds. Local network only, like /label.
"""
from __future__ import annotations

import time

from fastapi import APIRouter, Depends
from fastapi.responses import HTMLResponse

from sceneseen.commercial import build_progress

from .label import local_only

router = APIRouter(prefix="/build", tags=["build"], dependencies=[Depends(local_only)])


@router.get("/progress")
def progress() -> dict:
    """Per brand: stage, done/total, rate (photos a second) and seconds left, from the stage's own pace."""
    now, out = time.time(), {}
    for brand, e in build_progress.read().items():
        done, total = e.get("done", 0), e.get("total", 0)
        rate = left = None
        took = now - e.get("stage_started", now) if e.get("state") == "running" else 0
        if took > 5 and done > e.get("stage_start_done", 0):
            rate = (done - e["stage_start_done"]) / took
            left = (total - done) / rate
        out[brand] = {**e, "rate": rate, "seconds_left": left, "seconds_since_update": now - e.get("updated", now)}
    return out


PAGE = """<!doctype html><html><head><meta charset="utf-8"><title>SceneSeen · catalogue build</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{font-family:-apple-system,system-ui,sans-serif;max-width:640px;margin:32px auto;padding:0 16px;color:#222}
h1{font-size:22px}.brand{border:1px solid #ddd;border-radius:10px;padding:16px;margin:14px 0}
.name{font-weight:600;font-size:17px}.stage{color:#555;margin:4px 0 10px}
.bar{height:14px;background:#eee;border-radius:7px;overflow:hidden}.fill{height:100%;background:#3b7ddd}
.done .fill{background:#2e9e5b}.failed .fill{background:#d04040}
.nums{display:flex;justify-content:space-between;margin-top:8px;font-variant-numeric:tabular-nums}
.left{font-size:20px;font-weight:600}.warn{color:#b26a00;margin-top:8px}.muted{color:#888;font-size:13px}
</style></head><body>
<h1>Catalogue build</h1><div id="list"><p class="muted">Loading…</p></div>
<p class="muted">Updates every 5 seconds. Garment finding saves its work every 200 photos, so a stopped build
continues where it left off.</p>
<script>
const mins = s => s < 90 ? Math.round(s) + " s" : s < 5400 ? Math.round(s / 60) + " min"
  : Math.floor(s / 3600) + " h " + Math.round(s % 3600 / 60) + " min";
async function tick() {
  let d; try { d = await (await fetch("/build/progress")).json(); } catch { return; }
  const brands = Object.keys(d).sort((a, b) => d[b].updated - d[a].updated);
  document.getElementById("list").innerHTML = brands.length ? brands.map(b => {
    const e = d[b], pct = e.total ? Math.min(100, 100 * e.done / e.total) : 0;
    let left = "", note = "";
    if (e.state === "running") {
      left = e.seconds_left != null ? "about " + mins(e.seconds_left) + " left" : "working out the time left…";
      note = e.seconds_since_update > 120 ? `<div class="warn">No progress for ${mins(e.seconds_since_update)}: is the
        Mac asleep or on battery, or did the build stop?</div>` : "";
    } else left = e.state === "done" ? "Finished" : "Stopped";
    return `<div class="brand ${e.state}"><div class="name">${b}</div>
      <div class="stage">${e.state === "running" ? e.stage : e.message}</div>
      <div class="bar"><div class="fill" style="width:${e.state === "done" ? 100 : pct}%"></div></div>
      <div class="nums"><span>${e.done.toLocaleString()} of ${e.total.toLocaleString()} photos
        ${e.rate ? "· " + e.rate.toFixed(1) + " a second" : ""}</span><span class="left">${left}</span></div>${note}</div>`;
  }).join("") : '<p class="muted">No build has run yet.</p>';
}
tick(); setInterval(tick, 5000);
</script></body></html>"""


@router.get("", response_class=HTMLResponse)
def page() -> str:
    return PAGE
