"""Blind pooled judgments by Claude (AI), NOT human ground truth. Correct = right coarse group AND box fits the object.
Unsure clusters are dropped. Recall is relative to pooled correct objects, so it is an upper bound on true recall."""
import json
from pathlib import Path
import numpy as np
O=Path(__file__).resolve().parents[1]/"results"
import os
JF=os.environ.get("DET_JUDGMENTS") or str(Path(__file__).resolve().parents[1]/"data/det_judgments.json"); J=json.load(open(JF))
P=json.load(open(O/"det_pool.json")); TOP=P["top"]; G_GARMENT={"top","trousers","footwear","hat"}; SMALL={"watch","eyewear","jewelry","bag","phone","cup","container"}
def iou(a,b):
    w=max(0,min(a[2],b[2])-max(a[0],b[0])); h=max(0,min(a[3],b[3])-max(a[1],b[1])); i=w*h
    return i/((a[2]-a[0])*(a[3]-a[1])+(b[2]-b[0])*(b[3]-b[1])-i+1e-9)
def nms(d):
    o=[]
    for x in sorted(d,key=lambda x:-x[1]):
        if all(x[0]!=y[0] or iou(x[2],y[2])<.6 for y in o): o.append(x)
    return o
D={n:json.load(open(O/f"det_{n}.json"))["dets"] for n in ["owlv2","gdino_t","llmdet_t","yolos_fp","dfine_l","dfine_s"]}
cap=lambda d:nms(d)[:TOP]
D={n:[cap(x) for x in v] for n,v in D.items()}          # each component keeps its own top boxes; a box inherits the verdict of its cluster's representative box (IoU>=0.5), so it is not always the box that was judged
keep=lambda d,f:[x for x in d if f(x[0])]
OBJ=lambda g:g not in G_GARMENT
for nm,(x,y) in {"H1 dfine_l objects + owlv2 garments":("dfine_l","owlv2"),"H2 dfine_l objects + gdino_t garments":("dfine_l","gdino_t"),"H3 dfine_l objects + yolos_fp garments":("dfine_l","yolos_fp"),"H4 dfine_s objects + owlv2 garments":("dfine_s","owlv2")}.items():
    D[nm]=[keep(a,OBJ)+keep(b,lambda g:not OBJ(g)) for a,b in zip(D[x],D[y])]
def rows(n,groups=None,sel=None):
    o=[]
    for fi in (range(len(P["pool"])) if sel is None else sel):
        cl=P["pool"][fi]
        ok={i:min(g) for g in J["correct"][fi] for i in g}; un=set(J["unsure"][fi]); seen=set()
        for g,s,b in D[n][fi]:
            if groups and g not in groups: continue
            m=max(((iou(c["b"],b),i) for i,c in enumerate(cl) if c["g"]==g),default=(0,-1))
            if m[0]<.5 or m[1] in un: continue
            k=ok.get(m[1]); 
            if k is not None and k not in seen: seen.add(k); o.append((s,1))
            else: o.append((s,0))
    return sorted(o,reverse=True)
def objs(groups=None): return sum(1 for fi,c in enumerate(J["correct"]) for g in c if not groups or P["pool"][fi][g[0]]["g"] in groups)
R={"note":__doc__,"frames":16,"correct_objects":objs(),"clusters":sum(map(len,P["pool"])),"unsure":sum(map(len,J["unsure"]))}
for n in D:
    R[n]={}
    for nm,gr in [("all",None),("garments",G_GARMENT),("small",SMALL),("other",{"seat","table","bed","lamp","vehicle","tv","laptop"})]:
        r=rows(n,gr); N=objs(gr)
        if not N: continue
        y=np.array([x[1] for x in r]) if r else np.zeros(0); tp=y.cumsum(); p=tp/np.arange(1,len(y)+1) if len(y) else y
        ap=float(sum(p[i] for i in range(len(y)) if y[i])/N) if len(y) else 0
        e=R[n][nm]={"n_objects":N,"AP":round(ap,3),"pooled_recall_max":round(float(y.sum()/N),3)}
        for t in (.3,.4,.5):
            q=[v for s,v in r if s>=t]
            e[f"@{t}"]=dict(n=len(q),P=round(sum(q)/len(q),2) if q else None,R=round(sum(q)/N,2))
def ap(n,sel):
    r=rows(n,None,sel); N=sum(len(J["correct"][i]) for i in sel); y=np.array([v for _,v in r]); p=y.cumsum()/np.arange(1,len(y)+1); return float((p*y).sum()/max(1,N))
rg=np.random.default_rng(0); S=[rg.integers(0,16,16) for _ in range(1000)]
R["bootstrap_AP_95"]={n:[round(float(q),3) for q in np.percentile([ap(n,s) for s in S],[2.5,97.5])] for n in D}
R["diff_vs_owlv2_AP_95"]={n:[round(float(q),3) for q in np.percentile([ap(n,s)-ap("owlv2",s) for s in S],[2.5,97.5])] for n in D if n!="owlv2"}
json.dump(R,open(O/("detect_human.json" if J.get("human") else "detect.json"),"w"),indent=1)
print({k:v for k,v in R.items() if not isinstance(v,dict)})
for n in D: print(n); [print("  ",k,v) for k,v in R[n].items()]
