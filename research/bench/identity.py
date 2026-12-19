"""Cross-shot object identity on 288 AI-labelled pairs (91 S / 94 D / 103 U). NOT human ground truth.
Pairs were stratified when sampled, so class balance is not the natural rate. Leave-one-video-out thresholds."""
import json, sys
from pathlib import Path
import numpy as np
from sklearn.metrics import roc_auc_score
from sklearn.cluster import AgglomerativeClustering
R = Path(__file__).resolve().parents[2]; D = R/"data/study/product_matching"
crops = json.load(open(D/"crops.json")); ix = {c["id"]: i for i, c in enumerate(crops)}
P = json.load(open(R/"phase0/data/pairs.json"))["pairs"]; L = json.load(open(R/"phase0/data/pair_labels.json"))["labels"]
pr = [(ix[p["a"]], ix[p["b"]], L[p["id"]] == "S", p["video"], p["same_scene"]) for p in P if L[p["id"]] in "SD"]
y = np.array([x[2] for x in pr]); vid = np.array([x[3] for x in pr]); ss = np.array([x[4] for x in pr])
def prf(pred):
    tp = (pred & y).sum(); fp = (pred & ~y).sum(); fn = (~pred & y).sum()
    p = tp/max(1, tp+fp); r = tp/max(1, tp+fn)
    return dict(tp=int(tp), fp=int(fp), fn=int(fn), merge_precision=round(p,3), merge_recall=round(r,3), f1=round(2*p*r/max(1e-9,p+r),3))
def best_th(s, y, min_p=None):
    c = []
    for t in np.unique(s):
        q = s >= t; p = y[q].mean(); r = (q & y).sum()/y.sum(); c.append((2*p*r/max(1e-9,p+r) if min_p is None else (r if p >= min_p else -1), t))
    m = max(c); return m[1] if m[0] >= 0 else 9
rep = {"n_same": int(y.sum()), "n_diff": int((~y).sum()), "n_videos": len(set(vid)), "label_source": "AI (Claude), not human-verified",
       "baseline_one_per_type_per_scene": prf(ss), "baseline_one_per_type_per_video": prf(np.ones_like(y))}
def boot(s):
    rg = np.random.default_rng(0); o = []; vs = sorted(set(vid))
    for _ in range(1000):
        i = np.concatenate([np.where(vid == v)[0] for v in rg.choice(vs, len(vs))])
        if 0 < y[i].sum() < len(i): o.append(roc_auc_score(y[i], s[i]))
    return [round(float(x),3) for x in np.percentile(o,[2.5,97.5])]
E = {p.stem[4:]: np.load(p) for p in sorted(D.glob("emb_*.npy"))}
E = {k: v/np.linalg.norm(v, axis=1, keepdims=True) for k, v in E.items()}
if "marqo_ecommerce_b" in E: E["marqo+dinov2b"] = np.hstack([E["marqo_ecommerce_b"], E["dinov2_base"]])/np.sqrt(2)
for n, e in E.items():
    s = np.array([float(e[a]@e[b]) for a, b, *_ in pr]); out = {"auc": round(roc_auc_score(y, s),3), "auc_ci95_videos": boot(s)}
    for nm, mp in [("lovo_bestF1", None), ("lovo_targetP95", .95)]:
        pred = np.zeros(len(y), bool)
        for v in set(vid):
            te = vid == v
            pred[te] = s[te] >= best_th(s[~te], y[~te], mp)
        out[nm] = prf(pred)
    # scene-constrained variant: same scene AND similar
    pred = np.zeros(len(y), bool)
    for v in set(vid):
        te = vid == v; tr = ~te & ss
        pred[te] = (s[te] >= best_th(s[tr], y[tr])) & ss[te]
    out["lovo_scene_constrained"] = prf(pred)
    rep[n] = out
# Full clustering with cannot-link inside a shot (two boxes of one type in one frame are different objects)
by = {}
for i, c in enumerate(crops): by.setdefault((c["video"], c["type"]), []).append(i)
e = E["marqo_ecommerce_b"]; pairs = {(a,b) for a,b,*_ in pr}
for th in (.2,.25,.3,.35,.4):
    lab = {}; k = 0
    for g in by.values():
        S = 1 - e[g]@e[g].T; np.fill_diagonal(S, 0)
        for i in range(len(g)):
            for j in range(len(g)):
                if i != j and crops[g[i]]["shot"] == crops[g[j]]["shot"]: S[i,j] = 10
        l = np.arange(1) if len(g)==1 else AgglomerativeClustering(None, metric="precomputed", linkage="complete", distance_threshold=th).fit_predict(S)
        for i, q in zip(g, l): lab[i] = k+int(q)
        k += int(max(l))+1
    rep[f"cluster_complete_marqo_dist{th}"] = {**prf(np.array([lab[a]==lab[b] for a,b,*_ in pr])), "clusters": k, "crops": len(crops), "note": "threshold sweep on the same pairs: descriptive, not held-out"}
json.dump(rep, open(R/"phase0/results/identity.json","w"), indent=1); print(json.dumps(rep))
