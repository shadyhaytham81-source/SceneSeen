"""GET /label/rate: rate results by tapping what is wrong with them. The rating follows from that (rating_rules.py).

Shows the garments labelled at /label, next to the products the app suggested. Brand, name, rank and earlier ratings are
left out on purpose, so they cannot sway the answer. Everybody gets the garments in the same order: two people who each
rate the first 30 have rated the same 30.
"""
from __future__ import annotations

import hashlib
from collections import defaultdict

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import HTMLResponse
from pydantic import BaseModel

from ..deps import get_catalogue, get_feedback, get_scan_service, get_store
from ..services import rating_rules as rules
from ..services.feedback import FeedbackLog
from .label import PATTERNS, SWATCHES, TYPE_NAMES, Answer, answer, local_only

router = APIRouter(prefix="/label/rate", tags=["label"], dependencies=[Depends(local_only)])
SETUP = "The ratings table is missing. Run backend/db/006_rating_reasons.sql once in the Supabase SQL editor, then reload."
AI = "Claude"                                    # its ratings are kept apart from people's
PHOTOS = 6                                       # most photos of a product to look through


class Check(BaseModel):
    item_id: str
    product_id: str
    reasons: list[str] = []
    cannot_tell: bool = False


def _mixed(text: str) -> str:
    """The same shuffled order on every computer."""
    return hashlib.sha1(text.encode()).hexdigest()


def _type_name(t: str) -> str:
    return TYPE_NAMES.get(t, t.replace("_", " ").capitalize())


def _label(t: dict) -> dict:
    """What the page shows about a garment's label, and what is chosen when it is fixed."""
    return {"type": _type_name(t["type"]), "colour": PATTERNS.get(t["colour"], t["colour"]),
            "chosen": {"type": t["type"], "colour": t["colour"]}, "close": [_type_name(x) for x in rules.close_to(t["type"])]}


def _saved(feedback) -> list[dict]:
    try:
        return feedback.checks()
    except httpx.HTTPStatusError as e:
        if e.response.status_code == 404:
            raise HTTPException(503, SETUP) from e
        raise


def agreement(checks: list[dict]) -> dict:
    """Of the results two people rated, how often they gave the same rating. The AI's ratings do not count."""
    by_pair: dict[tuple, list[str]] = defaultdict(list)
    for c in checks:
        if c["verdict"] and c["contributor"] != AI:
            by_pair[(c["item_id"], c["product_id"])].append(c["verdict"])
    pairs = [(a, b) for v in by_pair.values() for i, a in enumerate(v) for b in v[i + 1:]]
    return {"pairs": len(pairs), "same": sum(a == b for a, b in pairs)}


@router.get("/items")
def items(feedback: FeedbackLog = Depends(get_feedback), catalogue=Depends(get_catalogue), store=Depends(get_store)):
    checks, tapped, truth = _saved(feedback), feedback.tapped(), feedback.truth()
    mine = {(c["item_id"], c["product_id"]): c for c in checks if c["contributor"] == feedback.contributor}
    ai = {(c["item_id"], c["product_id"]): {"reasons": c["reasons"], "verdict": c["verdict"]}
          for c in checks if c["contributor"] == AI and c["verdict"]}
    photos = catalogue.images if catalogue else {}
    out = []
    for c in feedback.crops():
        t = truth.get(c["id"])
        if not t or t.get("skip") or not t.get("type"):
            continue
        products = []
        for s in sorted(c["shown"], key=lambda s: _mixed(c["id"] + s["product_id"])):
            pid = s["product_id"]
            product = store.products.get(pid)
            if product is None:                          # no longer sold
                continue
            pics = list(dict.fromkeys([*photos.get(pid, []), *([product.image_url] if product.image_url else [])]))
            answer = mine.get((c["id"], pid))
            products.append({"id": pid, "photos": pics[:PHOTOS], "tapped": (c["id"], pid) in tapped,
                             "answer": answer and {"reasons": answer["reasons"], "verdict": answer["verdict"]},
                             "ai": ai.get((c["id"], pid))})
        if products:
            out.append({"id": c["id"], **_label(t), "products": products})
    out.sort(key=lambda g: (not any(p["tapped"] for p in g["products"]), _mixed(g["id"])))
    return {"name": feedback.contributor, "garments": out, "agreement": agreement(checks),
            "reasons": [{"id": k, "group": g, "name": n} for k, (g, n) in rules.REASONS.items()], "small": sorted(rules.SMALL)}


@router.get("/photos/{item_id}")
def closest_first(item_id: str, feedback: FeedbackLog = Depends(get_feedback), catalogue=Depends(get_catalogue),
                  service=Depends(get_scan_service)):
    """product id -> its photos, the one the app shows for this garment first. The shop's first photo may be another colour."""
    file = feedback.crop_file(item_id)
    if file is None or catalogue is None:
        return {}
    shown = next((c["shown"] for c in feedback.crops() if c["id"] == item_id), [])
    vector = service.embedder.embed(file.read_bytes())
    return {s["product_id"]: list(dict.fromkeys(catalogue.photos_like(s["product_id"], vector)))[:PHOTOS] for s in shown}


@router.post("")
def save(body: Check, feedback: FeedbackLog = Depends(get_feedback)):
    try:
        verdict = None if body.cannot_tell else rules.verdict(set(body.reasons))
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    reasons = [] if body.cannot_tell else [r for r in rules.REASONS if r in body.reasons]
    try:
        known = feedback.check(body.item_id, body.product_id, reasons, verdict)
    except (ValueError, httpx.HTTPError) as e:
        raise HTTPException(502, "Supabase did not save it. Check the connection and try again.") from e
    if not known:
        raise HTTPException(404, "that product was not suggested for this garment")
    return {"reasons": reasons, "verdict": verdict}


@router.post("/label/{item_id}")
def fix_label(item_id: str, body: Answer, feedback: FeedbackLog = Depends(get_feedback)):
    """The same answer as on /label, but checked to be saved. Returns the new label, or null for a skipped garment."""
    answer(item_id, body, feedback)
    try:
        t = feedback.truth().get(item_id)
    except httpx.HTTPError as e:
        raise HTTPException(502, "Supabase could not be reached. Try again.") from e
    if not t or bool(t["skip"]) != body.skip or (not body.skip and (t["type"], t["colour"]) != (body.type, body.colour)):
        raise HTTPException(502, "Supabase did not save the label. Try again.")
    return {"label": None if body.skip else _label(t)}


@router.get("", response_class=HTMLResponse)
def page():
    return PAGE


PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer"><title>SceneSeen: rate results</title>
<style>
  :root { color-scheme: light dark; --bg:#fafaf9; --card:#fff; --fg:#1c1917; --line:#d6d3d1; --yes:#15803d; --mid:#a16207; --no:#b91c1c; }
  @media (prefers-color-scheme: dark) { :root { --bg:#1c1917; --card:#292524; --fg:#f5f5f4; --line:#57534e; --yes:#15803d; --mid:#a16207; --no:#dc2626; } }
  * { box-sizing:border-box; } [hidden] { display:none !important; }
  body { margin:0; font:16px/1.4 -apple-system, system-ui, sans-serif; background:var(--bg); color:var(--fg); min-height:100dvh; display:flex; flex-direction:column; }
  header, main { width:100%; max-width:980px; margin:0 auto; padding:12px 16px; }
  header { display:flex; gap:6px 16px; align-items:center; flex-wrap:wrap; }
  h1 { font-size:18px; margin:0; } a { color:inherit; } .grow { flex:1; }
  .bar { width:100%; height:6px; border-radius:3px; background:var(--line); overflow:hidden; } .bar div { height:100%; background:var(--yes); width:0; }
  main { flex:1; }
  .pair { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
  figure { margin:0; min-width:0; } figcaption { font-weight:600; margin-bottom:6px; }
  .frame { height:min(52vh, 480px); border-radius:12px; background:var(--card); border:1px solid var(--line); overflow:hidden; }
  .frame img { width:100%; height:100%; object-fit:contain; display:block; }
  .under { min-height:52px; padding-top:6px; display:flex; gap:6px; flex-wrap:wrap; align-items:center; }
  .under button { padding:0; width:40px; height:44px; border-radius:6px; overflow:hidden; } .under button img { width:100%; height:100%; object-fit:cover; display:block; }
  .under button.on { outline:3px solid var(--fg); outline-offset:1px; }
  h2 { font-size:16px; margin:10px 0 6px; }
  .groups { display:flex; flex-wrap:wrap; gap:8px 24px; } .group { display:flex; flex-wrap:wrap; gap:6px; align-items:center; } .group b { min-width:52px; }
  button { font:inherit; color:var(--fg); background:var(--card); border:1px solid var(--line); border-radius:10px; min-height:44px; padding:8px 14px; cursor:pointer; }
  button:focus-visible, a:focus-visible, select:focus-visible { outline:3px solid #2563eb; outline-offset:2px; }
  .group button.on { background:var(--fg); color:var(--bg); border-color:var(--fg); }
  .under #fix { width:auto; height:auto; min-height:36px; padding:4px 10px; border-radius:8px; }
  #jump { margin:0 0 8px; } #choices { display:grid; gap:8px; } #choices .group b { flex-basis:100%; } #choices button.on { background:var(--fg); color:var(--bg); border-color:var(--fg); }
  .sw { display:inline-block; width:14px; height:14px; border-radius:50%; margin-right:6px; vertical-align:-2px; border:1px solid #8888; }
  #fix-save { background:var(--fg); color:var(--bg); font-weight:700; } #fix-save:disabled { opacity:.45; cursor:default; } #fix-title:focus { outline:none; }
  footer { position:sticky; bottom:0; background:var(--bg); border-top:1px solid var(--line); padding:10px 16px max(10px, env(safe-area-inset-bottom)); }
  .actions { max-width:948px; margin:0 auto; display:flex; gap:8px; flex-wrap:wrap; }
  .verdicts { flex:1; display:flex; gap:8px; min-width:270px; } .verdicts button { flex:1; font-weight:700; }
  .verdicts button.on { color:#fff; } #yes.on { background:var(--yes); border-color:var(--yes); } #mid.on { background:var(--mid); border-color:var(--mid); } #no.on { background:var(--no); border-color:var(--no); }
  #say { max-width:948px; margin:0 auto 8px; min-height:22px; } #say.bad { color:var(--no); font-weight:600; }
  select { font:inherit; color:var(--fg); background:var(--card); border:1px solid var(--line); border-radius:8px; padding:6px; min-height:36px; }
  @media (max-width:620px) { .frame { height:25vh; } .actions { gap:6px; } header, main { padding:8px 12px; } #photos { flex-wrap:nowrap; overflow-x:auto; padding:5px; } #photos button { flex:none; width:32px; height:40px; min-height:0; } .group button { padding:6px 10px; } .groups { gap:6px; } h2 { margin:4px 0; } .verdicts { order:-1; flex-basis:100%; } .actions > button { flex:1; } }
</style></head><body>
<header><h1>Rate results</h1><span id="count"></span><span class="grow"></span>
  <select id="which" aria-label="Which results to show"><option value="left">Left to rate</option><option value="all">All results</option><option value="ai" hidden>Claude's ratings</option></select>
  <a href="/label">Label scans</a><a href="/label/scores">Scores</a>
  <div class="bar"><div id="done"></div></div></header>
<main id="work" hidden>
  <div class="pair">
    <figure><figcaption>On screen</figcaption><div class="frame"><img id="scan" alt="The garment on screen"></div>
      <div class="under"><span id="label"></span> <button id="fix">Fix this label</button></div></figure>
    <figure><figcaption id="which-product">Product</figcaption><div class="frame"><img id="product" alt="The suggested product"></div>
      <div class="under" id="photos"></div></figure>
  </div>
  <section id="rating"><h2>Tap everything that is different</h2>
    <div class="groups" id="reasons"></div></section>
  <section id="fixing" hidden><h2 id="fix-title" tabindex="-1">What is the garment on screen?</h2>
    <p id="jump"><button id="to-colour">Go to colours</button></p><div id="choices"></div></section>
</main>
<main id="message"><p id="text">Loading the garments…</p></main>
<footer id="foot" hidden><div id="say" role="status"></div>
  <div class="actions"><div class="verdicts"><button id="yes">Yes</button><button id="mid">Mid</button><button id="no">No</button></div>
    <button id="back">Back</button><button id="skip">Can't tell</button></div>
  <div class="actions" id="fix-actions" hidden><button id="fix-save">Save label</button><button id="fix-cancel">Cancel</button>
    <button id="fix-part">Part of another garment</button><button id="fix-skip">Not clothing / can't tell</button></div></footer>
<script>
{{swatches}}const $ = id => document.getElementById(id), WORD = {yes:'Yes', mid:'Mid', no:'No'};
let data, list = [], at = 0, off = new Set(), busy = false, options, chosen = null;      // chosen: the label being fixed
function verdict() {                                   // the same rule as rating_rules.py, which has the last word
  if (off.has('wrong_type')) return 'no';
  const style = off.has('pattern') || data.small.filter(r => off.has(r)).length >= 2;
  return ['yes', 'mid', 'no'][Math.min(2, off.has('close_type') + off.has('colour') + style)];
}
function message(text) { $('work').hidden = $('foot').hidden = true; $('message').hidden = false; $('text').textContent = text; }
function say(text, bad) { $('say').textContent = text; $('say').className = bad ? 'bad' : ''; }
async function load() {
  let r;
  try { r = await fetch('/label/rate/items'); } catch { return message('The backend is not answering. Start it and reload.'); }
  if (!r.ok) { const e = await r.json().catch(() => ({})); return message(e.detail || 'The garments could not be loaded.'); }
  data = await r.json();
  const groups = [...new Set(data.reasons.map(x => x.group))];
  groups.forEach(g => {
    const box = document.createElement('div'); box.className = 'group'; box.innerHTML = `<b>${g}</b>`;
    data.reasons.filter(x => x.group === g).forEach(x => {
      const b = document.createElement('button'); b.dataset.reason = x.id; b.textContent = x.name; b.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-keyshortcuts', data.reasons.indexOf(x) + 1); b.onclick = () => toggle(x.id); box.append(b);
    });
    $('reasons').append(box);
  });
  list = data.garments.flatMap(g => g.products.map((p, n) => ({g, p, n})));
  if (!list.length) return message('Nothing to rate yet. Label some scans first.');
  $('which').querySelector('[value=ai]').hidden = !list.some(x => x.p.ai);
  if (linked()) return;
  at = list.findIndex(x => !x.p.answer);
  at < 0 ? finished() : show();
}
function linked() {                                    // /label/rate#<start of a garment's id> opens that garment
  const id = location.hash.slice(1), k = id ? list.findIndex(x => x.g.id.startsWith(id)) : -1;
  if (k >= 0 && !busy) { at = k; show(); }
  return k >= 0;
}
window.onhashchange = linked;
function closeFix() {
  chosen = null; $('fixing').hidden = $('fix-actions').hidden = true;
  $('rating').hidden = $('back').parentElement.hidden = $('fix').hidden = false;
}
async function openFix() {
  if (busy) return;
  busy = true;
  try {
    if (!options) {
      const r = await fetch('/label/options'); if (!r.ok) throw 0;
      options = await r.json();
      const row = (name, kind, all) => `<div class="group"><b>${name}</b>` + all.map(x => `<button data-${kind}="${x.id}" aria-pressed="false">` +
        (kind === 'colour' ? `<span class="sw" style="background:${SW[x.id]}"></span>` : '') + `${x.name}</button>`).join('') + '</div>';
      $('choices').innerHTML = options.groups.map(g => row(g.name.replace('&', '&amp;'), 'type', g.types)).join('') +
        row('Main colour', 'colour', options.colours.map(c => ({id: c, name: c}))) + row('Or a pattern', 'colour', options.patterns);
      $('choices').querySelectorAll('button').forEach(b => b.onclick = () => {
        if (busy) return;
        const kind = b.dataset.type ? 'type' : 'colour'; chosen[kind] = b.dataset[kind]; markFix();
      });
    }
  } catch { return say('The labels could not be loaded. Try again.', true); }
  finally { busy = false; }
  chosen = {...list[at].g.chosen};
  $('fixing').hidden = $('fix-actions').hidden = false; $('rating').hidden = $('back').parentElement.hidden = $('fix').hidden = true;
  markFix(); $('fix-title').focus({preventScroll: true});
}
function markFix() {
  const old = list[at].g.chosen, name = {};
  $('choices').querySelectorAll('button').forEach(b => {
    const kind = b.dataset.type ? 'type' : 'colour', on = b.dataset[kind] === chosen[kind];
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); if (on) name[kind] = b.textContent;
  });
  const same = old.type === chosen.type && old.colour === chosen.colour;
  $('fix-save').disabled = same;
  say(same ? 'Pick the right type and colour. The current label is marked.' : `New label: ${name.type}, ${name.colour}.`);
}
async function saveFix(body) {
  if (busy) return;
  busy = true; say('Saving the label…');
  const g = list[at].g, before = g.chosen.type, now = list[at];
  try {
    const r = await fetch(`/label/rate/label/${g.id}`, {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body)});
    if (!r.ok) { const e = await r.json().catch(() => ({})); return say('Label not saved. ' + (typeof e.detail === 'string' ? e.detail : 'Try again.'), true); }
    const {label} = await r.json();
    if (!label) {                                        // nothing to rate on this one any more
      const next = list.findIndex((x, n) => n > at && x.g !== g && ($('which').value === 'all' || !x.p.answer)), to = list[next];
      list = list.filter(x => x.g !== g); closeFix();
      at = to ? list.indexOf(to) : list.findIndex(x => !x.p.answer);
      if (at < 0) return finished();
      show(); return say('Label saved. That garment is left out, so here is the next one.');
    }
    const keep = new Set(off); Object.assign(g, label); show();
    const rated = g.products.filter(p => p.answer).length;
    if (before === label.chosen.type) { off = keep; mark(); }           // only the colour changed: keep the taps so far
    say('Label saved.' + (rated ? ` You rated ${rated} of this garment's results before: use Back to check them.` : ''));
  } catch { say('Label not saved. The backend is not answering; try again.', true); }
  finally { busy = false; }
}
function progress() {
  const done = list.filter(x => x.p.answer).length;
  if ($('which').value === 'ai') {
    const all = list.filter(x => x.p.ai), n = v => all.filter(x => x.p.ai.verdict === v).length;
    $('count').textContent = `Claude rated ${all.length}: ${n('yes')} Yes, ${n('mid')} Mid, ${n('no')} No`;
    $('done').style.width = 100 * all.filter(x => x.p.answer).length / all.length + '%';
    return;
  }
  $('count').textContent = `${done} of ${list.length} rated` + (data.agreement.pairs ? `, ${Math.round(100 * data.agreement.same / data.agreement.pairs)}% agreement on ${data.agreement.pairs} rated by two people` : '');
  $('done').style.width = 100 * done / list.length + '%';
}
function photo(url, img) { img.onerror = () => { img.alt = 'This photo could not be loaded'; }; img.src = url || ''; }
function ordered(g) {                                  // asked once per garment; if it fails, the shop's order stays
  return g.ordered ||= fetch(`/label/rate/photos/${g.id}`).then(r => r.ok ? r.json() : {}).catch(() => ({}))
    .then(o => g.products.forEach(p => { if ((o[p.id] || []).length) p.photos = o[p.id]; }));
}
function photos(p) {
  $('product').alt = 'The suggested product'; photo(p.photos[0], $('product')); $('photos').replaceChildren();
  if (p.photos.length > 1) p.photos.forEach((u, k) => {
    const b = document.createElement('button'), i = document.createElement('img'); i.src = u; i.alt = ''; b.append(i);
    b.setAttribute('aria-label', `Photo ${k + 1}`); b.className = k ? '' : 'on';
    b.onclick = () => { photo(u, $('product')); [...$('photos').children].forEach(x => x.classList.toggle('on', x === b)); };
    $('photos').append(b);
  });
}
function show() {
  const {g, p, n} = list[at];
  $('work').hidden = $('foot').hidden = false; $('message').hidden = true;
  $('scan').src = `/label/items/${g.id}.jpg`;
  closeFix(); $('label').textContent = `${g.type}, ${g.colour}`;
  $('which-product').textContent = `Product ${n + 1} of ${g.products.length}`;
  $('product').removeAttribute('src'); $('product').alt = ''; $('photos').replaceChildren();
  ordered(g).then(() => { if (list[at] && list[at].p === p) photos(p); });
  const ai = $('which').value === 'ai' && p.ai;          // only shown when asked for, so it cannot sway a first answer
  off = new Set(p.answer ? p.answer.reasons : ai ? ai.reasons : []); mark();
  if (p.answer) say(p.answer.verdict ? `You rated this ${WORD[p.answer.verdict]}. Change it if you like.` : "You said you can't tell.");
  if (ai) {
    const why = data.reasons.filter(r => ai.reasons.includes(r.id)).map(r => r.name.toLowerCase()).join(', ');
    if (!p.answer) $(ai.verdict).classList.add('on');
    say(`Claude: ${WORD[ai.verdict]}${why ? ', because of: ' + why : ', nothing different'}. ` + (p.answer ? (p.answer.verdict ? `You: ${WORD[p.answer.verdict]}.` : "You: can't tell.") : `Tap ${WORD[ai.verdict]} to agree, or change it. It saves as your own rating.`));
  }
  progress();
  const next = list[at + 1]; if (next) { ordered(next.g).then(() => { new Image().src = next.p.photos[0] || ''; }); new Image().src = `/label/items/${next.g.id}.jpg`; }
}
function mark() {
  document.querySelectorAll('[data-reason]').forEach(b => { const on = off.has(b.dataset.reason); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  const v = verdict(), close = list[at].g.close;
  document.querySelector('[data-reason=close_type]').hidden = !close.length;       // a dress has no close types
  ['yes', 'mid', 'no'].forEach(x => $(x).classList.toggle('on', x === v && (off.size > 0 || (list[at].p.answer || {}).verdict === 'yes')));
  say(off.has('close_type') ? `Close to ${list[at].g.type}: ${close.join(', ')}. Anything else is a wrong type.` :
      off.size ? `That makes it a ${WORD[v]}. Tap ${WORD[v]} to save.` : 'Nothing different? Tap Yes.');
}
function toggle(r) {
  if (busy) return;
  if (r === 'close_type' && !list[at].g.close.length) return;
  off.has(r) ? off.delete(r) : off.add(r);
  if (r === 'close_type') off.delete('wrong_type'); if (r === 'wrong_type') off.delete('close_type');
  mark();
}
function press(v) {
  if (v === verdict()) return send({reasons: [...off]});
  say(off.size ? `With these differences it is a ${WORD[verdict()]}. Tap what else is different, or remove one.` : `Tap what is different first, so we know why it is a ${WORD[v]}.`, true);
}
async function send(body) {
  if (busy) return;
  busy = true;
  const {g, p} = list[at];
  try {
    const r = await fetch('/label/rate', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({item_id: g.id, product_id: p.id, ...body})});
    if (!r.ok) { const e = await r.json().catch(() => ({})); return say('Not saved. ' + (typeof e.detail === 'string' ? e.detail : 'Try again.'), true); }
    p.answer = await r.json(); move();
  } catch { say('Not saved. The backend is not answering; try again.', true); }
  finally { busy = false; }
}
function move() {
  const all = $('which').value === 'all';
  if ($('which').value === 'ai') {
    const next = list.findIndex((x, n) => n > at && x.p.ai);
    if (next < 0) return message("That was the last of Claude's ratings.");
    at = next; return show();
  }
  let k = list.findIndex((x, n) => n > at && (all || !x.p.answer));
  if (k < 0 && !all) k = list.findIndex(x => !x.p.answer);
  if (k < 0) return finished();
  at = k; show();
}
function finished() { progress(); message('Everything is rated. Thank you! Choose "All results" to look through your answers.'); }
['yes', 'mid', 'no'].forEach(v => $(v).onclick = () => press(v));
$('fix').onclick = openFix;
$('to-colour').onclick = () => $('choices').querySelector('[data-colour]').parentElement.scrollIntoView({block: 'center'});
$('fix-save').onclick = () => saveFix(chosen);
$('fix-part').onclick = () => saveFix({skip: true, type: 'part_of_other'});
$('fix-skip').onclick = () => saveFix({skip: true});
$('fix-cancel').onclick = () => { if (!busy) { closeFix(); mark(); $('fix').focus(); } };
$('skip').onclick = () => send({cannot_tell: true});
$('back').onclick = () => {
  if (busy) return;
  let k = at - 1; if ($('which').value === 'ai') while (k >= 0 && !list[k].p.ai) k--;
  if (k >= 0) { at = k; show(); }
};
$('which').onchange = () => { if (!list.length || busy) return; if ($('which').value === 'all') { at = 0; show(); } else { at = -1; move(); } };
document.onkeydown = e => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || $('work').hidden || e.target.tagName === 'SELECT') return;
  if (chosen) { if (e.key === 'Escape') $('fix-cancel').click(); return; }       // the rating keys rest while a label is fixed
  const n = +e.key, k = e.key.toLowerCase();
  if (n >= 1 && n <= data.reasons.length) toggle(data.reasons[n - 1].id);
  else if (k === 'enter' && (e.target === document.body || e.target.dataset.reason)) press(verdict());
  else if ({y:1, m:1, n:1}[k]) press({y:'yes', m:'mid', n:'no'}[k]);
  else if (k === 'x') $('skip').click();
  else if (k === 'arrowleft') $('back').click();
  else return;
  e.preventDefault();
};
load();
</script></body></html>""".replace("{{swatches}}", SWATCHES)
