"""Human box answers -> detect_score.py judgments, plus Cohen's kappa. Usage: to_judgments.py ANNOTATOR [SECOND_ANNOTATOR]
Writes data/det_judgments_human_<a>.json; score with  DET_JUDGMENTS=that-file python bench/detect_score.py"""
import json,sys
from pathlib import Path
P0=Path(__file__).resolve().parents[1]; pool=json.load(open(P0/"results/det_pool.json"))["pool"]
L=lambda a:json.load(open(P0/f"data/human/boxes_{a}.json"))
def kappa(x,y):
    k=sorted(set(x)&set(y)); n=len(k); c=sorted({*x.values(),*y.values()}); po=sum(x[i]==y[i] for i in k)/n
    pe=sum((sum(x[i]==v for i in k)/n)*(sum(y[i]==v for i in k)/n) for v in c); return round((po-pe)/(1-pe),3) if pe<1 else 1.0,n
def main(a,b=None):
    d=L(a); need=[f"f{f}_b{i}" for f,c in enumerate(pool) for i in range(len(c))]+[f"f{f}_{s}" for f in range(len(pool)) for s in("missed","same")]
    miss=[k for k in need if k not in d]
    if miss: sys.exit(f"{len(miss)} of {len(need)} answers missing, e.g. {miss[:3]}")
    C,U,M=[],[],[]
    for f,c in enumerate(pool):
        right=[i for i in range(len(c)) if d[f"f{f}_b{i}"]=="right"]; par={i:i for i in right}
        def find(i):
            while par[i]!=i: i=par[i]
            return i
        for g in d[f"f{f}_same"].split():
            q=[int(x) for x in g.split("=")]; bad=[x for x in q if x not in par]
            if bad: sys.exit(f"frame {f}: {bad} were not marked right")
            for x in q[1:]: par[find(x)]=find(q[0])
        C.append([[i for i in right if find(i)==r] for r in right if find(r)==r]); U.append([i for i in range(len(c)) if d[f"f{f}_b{i}"]=="unsure"])
        M.append({k:int(v) for k,v in (x.split(":") for x in d[f"f{f}_missed"].split())})
    o=P0/f"data/det_judgments_human_{a}.json"; json.dump({"annotator":a,"human":True,"correct":C,"unsure":U,"missed_by_every_model":M},open(o,"w")); print("wrote",o.name)
    if b:
        x,y=({k:v for k,v in L(n).items() if "_b" in k} for n in (a,b)); print("kappa, n:",kappa(x,y))
if __name__=="__main__": main(*sys.argv[1:3])
