"""Step 1 of 2: copy the team's scans out of Supabase for FiftyOne (data/fiftyone/, never in Git).

    .venv/bin/python tools/fiftyone/export.py
    .venv-fiftyone/bin/python tools/fiftyone/view.py          then open http://localhost:5151

Two steps because FiftyOne does not support this project's Python version and has its own environment:
    python3.11 -m venv .venv-fiftyone && .venv-fiftyone/bin/pip install fiftyone umap-learn
The crops are frames from shows: keep them on your computer.
"""
import sys
from pathlib import Path

sys.path[0] = str(Path(__file__).resolve().parents[2])
Path("data/fiftyone/crops").mkdir(parents=True, exist_ok=True)
import json,logging,shutil
logging.disable(30)
import numpy as np
from collections import defaultdict,Counter
from PIL import Image
from backend.deps import get_feedback
from backend.services.wardrobe import WARDROBE,_shared,_area
from sceneseen.commercial.garment_crop import pad_box
from sceneseen.commercial.product_taxonomy import load_taxonomy
from backend.services.embedder import ClipEmbedder
fb=get_feedback(); out=Path("data/fiftyone/crops"); tax=load_taxonomy()
truth=fb.truth(); rated=defaultdict(dict)
for r in fb.db.read("feedback_ratings",order="at"):
    if r["verdict"]: rated[r["item_id"]][r["product_id"]]=r["verdict"]
products={p["id"]:p for p in fb.db.read("products")}
slot={}
for w in WARDROBE.values(): slot.setdefault(w.label.lower(),w.slot); slot.setdefault(w.category,w.slot)
rows=[]; by=defaultdict(list)
for c in fb.crops():
    f=fb.crop_file(c["id"])
    if not f: continue
    shutil.copy(f,out/f"{c['id']}.jpg"); b=c["item"]["box"]; box=[b["x"],b["y"],b["x"]+b["w"],b["y"]+b["h"]]
    lab=c["item"]["label"] or c["item"]["category"]; col=c["item"].get("colour"); name=lab[len(col)+1:] if col and lab.lower().startswith(col) else lab
    t=truth.get(c["id"]); part=bool(t and t.get("type")=="part_of_other"); t=None if t and t.get("skip") else t
    q=tax.detection_query(lab,c["item"]["category"],col)
    row=dict(id=c["id"],answered=c["id"] in truth,scan=c["scan_id"],who=c["contributor"] or "?",box=box,name=name.lower(),colour=col,conf=c["item"]["confidence"],slot=slot.get(name.lower()) or slot.get(c["item"]["category"]),
        part=part,true_type=t and t.get("type"),true_colour=t and t.get("colour"),
        detected_type=(q.strict_types or (None,))[0],
        type_ok=(t["type"] in q.strict_types) if t and t.get("type") else None,
        colour_ok=(tax.normalize_color(col) if hasattr(tax,"normalize_color") else col)==t["colour"] if t and t.get("colour") else None,
        shown=[dict(name=products[s["product_id"]]["title"] if s["product_id"] in products else s["product_id"],rank=s["rank"],sim=round(s["similarity"],3),verdict=rated[c["id"]].get(s["product_id"])) for s in c["shown"]])
    rows.append(row); by[c["scan_id"]].append(row)
for g in by.values():
    for a in g:
        a["others"]=[]; p=pad_box(a["box"],.08); w,h=p[2]-p[0],p[3]-p[1]
        for b in [a]+[x for x in g if x is not a]:
            o=[max(b["box"][0],p[0]),max(b["box"][1],p[1]),min(b["box"][2],p[2]),min(b["box"][3],p[3])]
            if o[2]>o[0] and o[3]>o[1]: a["others"].append(dict(name=b["name"],colour=b["colour"],conf=b["conf"],own=b is a,box=[(o[0]-p[0])/w,(o[1]-p[1])/h,(o[2]-o[0])/w,(o[3]-o[1])/h]))
        outer=[b for b in g if b is not a and b["slot"]=="top"==a["slot"] and _area(a["box"])<_area(b["box"]) and _shared(a["box"],b["box"])>.7*_area(a["box"])]
        o=min(outer,key=lambda b:_area(b["box"]),default=None)
        a["inner_of"]=o and o["id"]; a["outer_name"]=o and o["name"]; a["outer_colour"]=o and o["colour"]; a["outer_true"]=o and [o["true_type"],o["true_colour"]]
e=ClipEmbedder(); ims=[Image.open(out/f"{r['id']}.jpg").convert("RGB") for r in rows]
np.save("data/fiftyone/embeddings.npy",np.concatenate([e.encoder.embed(ims[i:i+32]) for i in range(0,len(ims),32)]))
json.dump(rows,open("data/fiftyone/scans.json","w"))
inn=[r for r in rows if r["inner_of"]]
print("garments",len(rows),"scans",len(by),"scans with a layer",len({r["scan"] for r in inn}),"inner garments",len(inn))
print("same colour name as outer",sum(r["colour"]==r["outer_colour"] and r["colour"] is not None for r in inn),"no colour",sum(r["colour"] is None for r in inn))
print(Counter((r["outer_name"],r["name"]) for r in inn).most_common(25))
L=[r for r in rows if r["true_type"]]
for n,s in (("layer",[r for r in L if r["inner_of"]]),("other tops",[r for r in L if not r["inner_of"] and r["slot"]=="top"]),("all",L)):
    print(n,len(s),"type ok",sum(bool(r["type_ok"]) for r in s),"colour ok",sum(bool(r["colour_ok"]) for r in s),"of",sum(r["colour_ok"] is not None for r in s),"none",sum(r["colour"] is None for r in s))
for r in inn:
    if r["true_type"]: print("  ",r["colour"],r["name"],"in",r["outer_colour"],r["outer_name"],"| really",r["true_colour"],r["true_type"],"| outer really",r["outer_true"])
