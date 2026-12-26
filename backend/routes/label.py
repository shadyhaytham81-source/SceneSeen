"""GET /label: a page for saying what each scanned garment really is (type and colour).

The answers (data/feedback/truth.jsonl) are what `backend/eval_scans.py` measures the detector, the colours and the
results against. Only for the team: it answers requests from this computer and the local network only, since the crops
are frames from shows.
"""
from __future__ import annotations

import ipaddress

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse
from pydantic import BaseModel

from ..deps import get_feedback
from ..services.feedback import FeedbackLog


def local_only(request: Request) -> None:
    try:
        ok = ipaddress.ip_address(request.client.host).is_private if request.client else False
    except ValueError:
        ok = request.client.host == "testclient"
    if not ok:
        raise HTTPException(403, "the label page is only available on the local network")


router = APIRouter(prefix="/label", tags=["label"], dependencies=[Depends(local_only)])

GROUPS = ["tops", "upper_layers", "outerwear", "skirts_dresses", "trousers", "shorts", "sets", "one_piece", "swimwear",
          "sleepwear", "footwear", "headwear", "bags", "accessories", "socks"]
GROUP_NAMES = {"tops": "Tops", "upper_layers": "Knits & sweats", "outerwear": "Jackets & coats",
               "skirts_dresses": "Dresses & skirts", "trousers": "Trousers", "shorts": "Shorts", "sets": "Sets",
               "one_piece": "One-piece", "swimwear": "Swimwear", "sleepwear": "Sleepwear", "footwear": "Shoes",
               "headwear": "Hats", "bags": "Bags", "accessories": "Accessories", "socks": "Socks"}
TYPE_NAMES = {"tshirt": "T-shirt", "long_sleeve_tee": "Long-sleeve tee", "tank_top": "Tank top", "knit_top": "Knit top",
              "shirt": "Shirt / blouse", "top": "Top (other)", "jersey": "Sports jersey", "pajama_set": "Pyjama set",
              "pajama_shorts": "Pyjama shorts", "swim_shorts": "Swim shorts", "sweat_shorts": "Sweat shorts",
              "denim_shorts": "Denim shorts", "lounge_pants": "Lounge pants", "bucket_hat": "Bucket hat",
              "tote_bag": "Tote bag", "jewelry": "Jewellery", "onesie": "Jumpsuit / onesie", "set": "Two-piece set"}
# Patterns are saved in the colour field (no new column). The scores count any of them as "multi", the only pattern
# answer the detector and the catalogue give.
PATTERNS = {"striped": "Stripes", "checked": "Checks / plaid", "polka_dot": "Polka dots", "floral": "Floral",
            "animal_print": "Animal print", "camo": "Camo", "graphic": "Graphic / logo print",
            "colour_block": "Colour block", "tie_dye": "Tie-dye", "paisley": "Paisley", "multi": "Several colours / other"}


# Saved as a skipped crop with this as its type (no new column), so the scores leave it out and we can still count how
# often the detector boxes a piece of one garment as another (a jacket's lower half as a skirt).
PART = "part_of_other"


class Answer(BaseModel):
    type: str | None = None
    colour: str | None = None
    skip: bool = False


@router.get("", response_class=HTMLResponse)
def page():
    return PAGE


@router.get("/options")
def options():
    from sceneseen.commercial.product_taxonomy import load_taxonomy

    tax = load_taxonomy()
    groups = [{"name": GROUP_NAMES[g], "types": [{"id": t, "name": TYPE_NAMES.get(t, t.replace("_", " ").capitalize())}
                                                for t in tax.order if tax.types[t]["umbrella"] == g]} for g in GROUPS]
    return {"groups": [g for g in groups if g["types"]], "colours": [*tax.data["colors"]],
            "patterns": [{"id": k, "name": v} for k, v in PATTERNS.items()]}


@router.get("/items")
def items(feedback: FeedbackLog = Depends(get_feedback)):
    from sceneseen.commercial.product_taxonomy import load_taxonomy

    tax, truth = load_taxonomy(), feedback.truth()

    def said(item: dict) -> dict:
        """The detector's answer in the page's terms: the first type it searches, and its colour."""
        q = tax.detection_query(item["label"], item["category"], item.get("colour"))
        return {"type": q.strict_types[0] if q.strict_types else None, "colour": item.get("colour")}

    return [{"id": c["id"], "detected": c["item"]["label"], "detected_type": c["item"]["category"],
             "said": said(c["item"]), "answer": truth.get(c["id"])} for c in feedback.crops()]


@router.get("/scores", response_class=HTMLResponse)
def scores(feedback: FeedbackLog = Depends(get_feedback)):
    from ..eval_scans import evaluator_from_scan_service, labelled

    team = team_summary(feedback)
    crops = labelled(feedback)
    if not crops:
        return SCORES.replace("{{body}}", team + "<p>Nothing labelled yet. <a href='/label'>Label some scans</a> first.</p>")
    ev = evaluator_from_scan_service()
    if ev is None:
        return SCORES.replace("{{body}}", team + "<p>The backend runs without models (SCENESEEN_MODELS=stub).</p>")
    return SCORES.replace("{{body}}", team + render_scores(ev.evaluate(crops)))


def team_summary(feedback) -> str:
    """With shared feedback: what each person added, how far two people's labels agree, and the storage used."""
    from collections import Counter, defaultdict
    from html import escape

    if not hasattr(feedback, "answers"):
        return ""
    try:
        crops, answers, used = feedback.crops(), feedback.answers(), feedback.storage_bytes()
        ratings = feedback.db.read("feedback_ratings", order="at", verdict="not.is.null")
    except Exception:
        return "<p class=muted>The team's numbers could not be read from Supabase.</p>"
    name = lambda n: escape(n or "(no name set)")
    scans, labels = Counter(c["contributor"] for c in crops), Counter(a["contributor"] for a in answers)
    rated = Counter(r["contributor"] for r in ratings)
    people = sorted(set(scans) | set(labels) | set(rated), key=lambda n: -scans[n])
    rows = "".join(f"<tr><td>{name(p)}</td><td>{scans[p]}</td><td>{rated[p]}</td><td>{labels[p]}</td></tr>" for p in people)
    by_crop: dict[str, list[dict]] = defaultdict(list)
    for a in answers:
        if not a["skip"]:
            by_crop[a["item_id"]].append(a)
    pairs = [(x, y) for v in by_crop.values() for i, x in enumerate(v) for y in v[i + 1:]]
    agree = (f"<p>Labelled by two people or more: {sum(len(v) > 1 for v in by_crop.values())} crops. They agree on the type "
             f"{sum(x['type'] == y['type'] for x, y in pairs) / len(pairs):.0%} of the time, on type and colour "
             f"{sum(x['type'] == y['type'] and x['colour'] == y['colour'] for x, y in pairs) / len(pairs):.0%}.</p>"
             if pairs else "")
    return (f"<h2>Team</h2><table class=scores><tr><th>Who</th><th>Garments scanned</th><th>Ratings</th>"
            f"<th>Crops labelled</th></tr>{rows}</table>{agree}"
            f"<p class=muted>{len(crops)} crops, {used / 1e6:.0f} MB of the free 1 GB of Supabase storage "
            f"({used / 1e9:.0%}). {len(ratings)} ratings in all.</p>")


def render_scores(report: dict) -> str:
    from html import escape

    cols = [("type", "Right type searched"), ("colour", "Right colour read"), ("colour_unknown", "Colour unknown"),
            ("top3_type", "Right type in top 3"), ("top3_both", "Right type + colour in top 3"),
            ("first_both", "First result right")]
    head = "".join(f"<th>{escape(t)}</th>" for _, t in cols)
    rows = "".join(f"<tr><td><b>{escape(v['name'])}</b><br><span class=muted>{escape(v['note'])}</span></td>"
                   + "".join(f"<td>{v[k]}%</td>" for k, _ in cols) + "</tr>" for v in report["versions"])
    names = [v["name"] for v in report["versions"]]
    items = []
    for it in report["items"]:
        t = it["truth"]
        cells = []
        for n in names:
            r = it["runs"][n]
            res = "".join(
                f"<figure class='{'ok' if x['type'] == t['type'] and t['colour'] in x['colours'] else 'type' if x['type'] == t['type'] else ''}'>"
                f"<img loading=lazy src='{escape(x['image'] or '')}' alt=''><figcaption>{escape(x['name'])}<br>"
                f"<span class=muted>{escape(x['type'] or '?')} · {escape(', '.join(x['colours']) or 'no colour')}</span></figcaption></figure>"
                for x in r["results"][:3])
            cells.append(f"<td><div class=muted>searched {escape(', '.join(r['searched'][:4]) or 'nothing')} · "
                         f"colour {escape(r['colour'] or 'unknown')}</div><div class=res>{res}</div></td>")
        items.append(f"<tr><td><img class=crop src='/label/items/{it['id']}.jpg' alt=''><div><b>{escape(t['type'])}, "
                     f"{escape(PATTERNS.get(t.get('pattern'), t['colour']))}</b></div><div class=muted>detector: {escape(it['detected'])}</div></td>"
                     + "".join(cells) + "</tr>")
    side = "".join(f"<th>{escape(n)}</th>" for n in names)
    return (f"<p>{report['crops']} labelled crops. Green: right type and colour. Yellow: right type only.</p>"
            f"<table class=scores><tr><th></th>{head}</tr>{rows}</table>"
            f"<h2>Each scan</h2><table class=items><tr><th>Scan</th>{side}</tr>{''.join(items)}</table>")


SCORES = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>SceneSeen · matching scores</title><style>
  :root { color-scheme: light dark; --line:#e7e5e4; --muted:#78716c; }
  @media (prefers-color-scheme: dark) { :root { --line:#44403c; --muted:#a8a29e; } }
  body { margin:0 auto; max-width:1200px; padding:16px; font:14px/1.4 -apple-system, system-ui, sans-serif; }
  table { border-collapse:collapse; width:100%; } th, td { border-bottom:1px solid var(--line); padding:8px; text-align:left; vertical-align:top; }
  .scores td:not(:first-child) { font-size:18px; font-variant-numeric:tabular-nums; } .muted { color:var(--muted); font-size:12px; }
  .crop { width:140px; border-radius:8px; } .res { display:flex; gap:6px; margin-top:4px; }
  figure { margin:0; width:110px; border:3px solid transparent; border-radius:8px; padding:2px; font-size:12px; }
  figure img { width:100%; aspect-ratio:3/4; object-fit:cover; border-radius:6px; background:#0001; }
  figure.ok { border-color:#16a34a; } figure.type { border-color:#eab308; }
</style></head><body><h1>Matching scores</h1><p><a href="/label">← Back to labelling</a></p>{{body}}</body></html>"""


@router.get("/items/{item_id}.jpg")
def crop(item_id: str, feedback: FeedbackLog = Depends(get_feedback)):
    f = feedback.crop_file(item_id)
    if not f:
        raise HTTPException(404, "unknown crop")
    return FileResponse(f, media_type="image/jpeg")


@router.post("/items/{item_id}", status_code=204)
def answer(item_id: str, body: Answer, feedback: FeedbackLog = Depends(get_feedback)):
    if not body.skip and not (body.type and body.colour):
        raise HTTPException(400, "give a type and a colour, or skip")
    if body.type == PART and not body.skip:
        raise HTTPException(400, "a part of another garment is saved as skipped")
    kind = (PART if body.type == PART else None) if body.skip else body.type
    if not feedback.set_truth(item_id, kind, None if body.skip else body.colour, body.skip):
        raise HTTPException(404, "unknown crop")


# How each colour and pattern is drawn, here and on /label/rate.
SWATCHES = """const SW = {black:'#111',white:'#fff',grey:'#9ca3af',beige:'#d6c7a1',brown:'#7c4a2a',red:'#dc2626',pink:'#f472b6',
  orange:'#f97316',yellow:'#facc15',green:'#16a34a',blue:'#2563eb',purple:'#7c3aed',
  multi:'conic-gradient(#dc2626,#facc15,#16a34a,#2563eb,#dc2626)',
  striped:'repeating-linear-gradient(0deg,#111 0 2px,#fff 2px 4px)',
  checked:'repeating-linear-gradient(0deg,#dc262688 0 3px,transparent 3px 6px),repeating-linear-gradient(90deg,#dc262688 0 3px,#fff 3px 6px)',
  polka_dot:'radial-gradient(circle,#111 1.5px,#fff 2px) 0 0/5px 5px',
  floral:'radial-gradient(circle at 30% 30%,#f472b6 2px,transparent 3px),radial-gradient(circle at 70% 70%,#facc15 2px,#16a34a 3px)',
  animal_print:'radial-gradient(circle at 30% 40%,#3b2414 2px,transparent 2.5px),radial-gradient(circle at 70% 65%,#3b2414 2px,#d6a85a 2.5px)',
  camo:'radial-gradient(circle at 30% 30%,#3f4f2a 3px,transparent 3.5px),radial-gradient(circle at 70% 70%,#6b5a3a 3px,#7d8b5a 3.5px)',
  graphic:'linear-gradient(#fff,#fff) center/6px 4px no-repeat,#111',
  colour_block:'linear-gradient(90deg,#2563eb 50%,#facc15 50%)',
  tie_dye:'conic-gradient(#f472b6,#7c3aed,#2563eb,#facc15,#f472b6)',
  paisley:'radial-gradient(ellipse at 40% 40%,#facc15 2px,#7c2d12 3px)'};
"""

PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>SceneSeen · label scans</title>
<style>
  :root { color-scheme: light dark; --bg:#fafaf9; --fg:#1c1917; --muted:#78716c; --line:#e7e5e4; --pick:#1c1917; --pickfg:#fff; }
  @media (prefers-color-scheme: dark) { :root { --bg:#1c1917; --fg:#f5f5f4; --muted:#a8a29e; --line:#44403c; --pick:#f5f5f4; --pickfg:#1c1917; } }
  * { box-sizing: border-box; }
  body { margin:0; font:15px/1.4 -apple-system, system-ui, sans-serif; background:var(--bg); color:var(--fg); }
  main { max-width: 980px; margin: 0 auto; padding: 16px; display:grid; gap:20px; grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr); }
  @media (max-width: 760px) { main { grid-template-columns: 1fr; } }
  header { max-width:980px; margin:0 auto; padding:16px 16px 0; display:flex; gap:12px; align-items:baseline; flex-wrap:wrap; }
  h1 { font-size:18px; margin:0; } .muted { color:var(--muted); } .grow { flex:1; }
  .photo { position:sticky; top:12px; align-self:start; }
  .photo img { width:100%; max-height:70vh; object-fit:contain; border-radius:12px; background:#0001; }
  .said { margin:8px 0 0; } .done { font-weight:600; }
  h2 { font-size:12px; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); margin:14px 0 6px; }
  .chips { display:flex; flex-wrap:wrap; gap:6px; }
  button { font:inherit; border:1px solid var(--line); background:transparent; color:var(--fg); border-radius:999px; padding:6px 12px; cursor:pointer; min-height:36px; }
  button.on { background:var(--pick); color:var(--pickfg); border-color:var(--pick); }
  button:focus-visible { outline:2px solid #2563eb; outline-offset:2px; }
  .sw { display:inline-block; width:12px; height:12px; border-radius:50%; margin-right:6px; vertical-align:-1px; border:1px solid #0003; }
  nav { display:flex; gap:8px; margin-bottom:4px; flex-wrap:wrap; }
  #right { border-color:#16a34a; color:#16a34a; font-weight:600; }
  a { color:inherit; }
</style></head><body>
<header><h1>Label scans</h1><span class="muted" id="count"></span><span class="grow"></span>
  <label class="muted"><input type="checkbox" id="todo" checked> Unlabelled only</label> <a href="/label/rate">Rate results</a> <a href="/label/scores">Scores</a></header>
<main>
  <section class="photo"><img id="img" alt="The scanned garment"><p class="said muted" id="said"></p><p class="done" id="state"></p></section>
  <section>
    <nav><button id="right">✓ Detector is right</button><button id="back">← Back</button><button id="part">Part of another garment</button><button id="skip">Not clothing / can't tell</button><button id="next">Next →</button></nav>
    <h2>Main colour</h2><div class="chips" id="colours"></div>
    <h2>Or a pattern</h2><div class="chips" id="patterns"></div>
    <div id="types"></div>
    <p class="muted">Pick what the garment really is, whatever the detector said. Choosing a type and a colour (or a pattern) saves it and moves on. Use "Part of another garment" when the box shows only a piece of something, such as the bottom of a jacket called a skirt.</p>
  </section>
</main>
<script>
{{swatches}}let items = [], i = 0, pick = {type:null, colour:null}, names = {};
const typeName = t => names[t] || t;
const $ = id => document.getElementById(id);
async function load() {
  const [opts, list] = await Promise.all([fetch('/label/options').then(r => r.json()), fetch('/label/items').then(r => r.json())]);
  items = list;
  opts.groups.forEach(g => g.types.forEach(t => names[t.id] = t.name));
  $('types').innerHTML = opts.groups.map(g => `<h2>${g.name}</h2><div class="chips">` +
    g.types.map(t => `<button data-type="${t.id}">${t.name}</button>`).join('') + '</div>').join('');
  $('colours').innerHTML = opts.colours.map(c => `<button data-colour="${c}"><span class="sw" style="background:${SW[c]}"></span>${c}</button>`).join('');
  $('patterns').innerHTML = opts.patterns.map(p => `<button data-colour="${p.id}"><span class="sw" style="background:${SW[p.id]}"></span>${p.name}</button>`).join('');
  opts.patterns.forEach(p => names[p.id] = p.name);
  document.querySelectorAll('[data-type]').forEach(b => b.onclick = () => choose('type', b.dataset.type));
  document.querySelectorAll('[data-colour]').forEach(b => b.onclick = () => choose('colour', b.dataset.colour));
  i = Math.max(0, items.findIndex(x => !x.answer)); show();
}
function visible(k) { return !$('todo').checked || !items[k].answer || k === i; }
function show() {
  if (!items.length) { $('said').textContent = 'No scans saved yet: scan something in the app first.'; return; }
  const it = items[i], a = it.answer || {};
  $('img').src = `/label/items/${it.id}.jpg`;
  $('said').textContent = `Detector said: ${it.detected}` + (it.said.type ? ` (${typeName(it.said.type)}, ${typeName(it.said.colour) || 'no colour'})` : '');
  $('state').textContent = a.skip ? (a.type === 'part_of_other' ? 'Part of another garment' : 'Skipped') : a.type ? 'Labelled' : '';
  pick = a.skip ? {type: null, colour: null} : {type: a.type || null, colour: a.colour || null};
  mark();
  const n = items.filter(x => x.answer).length;
  $('count').textContent = `${n} of ${items.length} labelled · #${i + 1}`;
}
function mark() {
  document.querySelectorAll('[data-type]').forEach(b => b.classList.toggle('on', b.dataset.type === pick.type));
  document.querySelectorAll('[data-colour]').forEach(b => b.classList.toggle('on', b.dataset.colour === pick.colour));
}
async function save(body) {
  const r = await fetch(`/label/items/${items[i].id}`, {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body)});
  if (!r.ok) { alert('Not saved: ' + (await r.text())); return; }
  items[i].answer = body; move(1);
}
function choose(k, v) { pick[k] = v; mark(); if (pick.type && pick.colour) save({type: pick.type, colour: pick.colour}); }
function move(d) {
  for (let k = i + d; k >= 0 && k < items.length; k += d) if (visible(k)) { i = k; return show(); }
  if (d > 0 && items.every(x => x.answer)) $('state').textContent = 'All labelled. Thank you!';
}
$('back').onclick = () => { const t = $('todo').checked; $('todo').checked = false; move(-1); $('todo').checked = t; };
$('next').onclick = () => move(1);
$('skip').onclick = () => save({skip: true});
$('part').onclick = () => save({skip: true, type: 'part_of_other'});
$('right').onclick = () => {
  const s = items[i].said;
  if (!s.type) { $('state').textContent = 'The detector found nothing we sell here: pick the type yourself.'; return; }
  pick = {type: s.type, colour: s.colour || pick.colour}; mark();
  if (pick.colour) save({type: pick.type, colour: pick.colour});
  else $('state').textContent = 'The detector read no colour: pick the colour.';
};
$('todo').onchange = show;
load();
</script></body></html>""".replace("{{swatches}}", SWATCHES)
