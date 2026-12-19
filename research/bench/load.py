"""Annotation load from existing caches: shots -> unique shots -> raw/kept detections -> type-scene groups, per minute."""
import json
from pathlib import Path
R = Path(__file__).resolve().parents[2]; rows = []
for d in sorted((R/"data/cache").iterdir()):
    u = next(iter(d.glob("unique_*.json")), None); r = d/"result.json"
    if not u or not r.exists(): continue
    r = json.loads(r.read_text()); U = json.loads(u.read_text())
    n = U["summary"]["unique_shots"]
    rows.append(dict(id=d.name, minutes=round(r["duration"]/60,2), shots=r["shot_count"], unique=n, scenes=r["scene_count"], keys=list(U)[:8]))
crops = json.load(open(R/"data/study/product_matching/crops.json"))
for x in rows:
    c = [k for k in crops if k["video"] == x["id"]]; x["crops"] = len(c); x["type_scene_groups"] = len({(k["scene"],k["type"]) for k in c})
T = {k: sum(x[k] for x in rows) for k in ["minutes","shots","unique","scenes","crops"]}
Y = [x for x in rows if x["crops"]]; M = sum(x["minutes"] for x in Y)
rep = {"rows": rows, "totals": T, "shots_per_min": T["shots"]/T["minutes"], "unique_per_min": T["unique"]/T["minutes"], "with_crops_minutes": M, "crops_per_min": sum(x["crops"] for x in Y)/M,
       "type_scene_groups_per_min": sum(x["type_scene_groups"] for x in Y)/M}
json.dump(rep, open(R/"phase0/results/load.json","w"), indent=1)
for x in rows: print({k:v for k,v in x.items() if k!='keys'})
print(rows[0]["keys"]); print({k:v for k,v in rep.items() if k!='rows'})
