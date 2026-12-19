"""Scene grouping: swap the visual embedding (same algorithm), tune 3 thresholds on dev, report val and leave-one-video-out.
Caveat: 6/9 labels were edited from OpenCLIP predictions (anchored), which favours OpenCLIP. 'blank' = 3 unanchored videos."""
import json, sys, itertools, dataclasses
from pathlib import Path
import numpy as np, torch
from PIL import Image
R=Path(__file__).resolve().parents[2]; sys.path.insert(0,str(R))
from sceneseen.config import load_config
from sceneseen.ground_truth import labelled_videos, load_label, nfc
from sceneseen.pipeline import load_stage_outputs
from sceneseen.media import probe
from sceneseen.grouping import similarity_matrix,cut_scores,select_boundaries
from sceneseen.evaluation import boundary_prf
cfg=load_config(); dev="mps"
import os
SP=json.load(open(R/"ground_truth/splits.json")); sp={nfc(s):k for k in("dev","val") for s in SP[k]}
from transformers import AutoModel, AutoImageProcessor
MODELS={"dinov2_s":"facebook/dinov2-small","dinov2_b":"facebook/dinov2-base","siglip2_b":"google/siglip2-base-patch16-224"}
vids=[]
for name,vp,lab in labelled_videos(cfg.paths.ground_truth_dir,cfg.paths.videos_dir,cfg.paths.cache_dir):
    try: info=probe(vp)
    except Exception as e: print("skip",name[:30],e); continue
    st=load_stage_outputs(cfg,info)
    gt=load_label(lab)["boundaries"]; key=nfc(name); s=sp.get(key) or sp.get(nfc(Path(name).stem))
    vids.append(dict(name=name,split=s,info=info,st=st,gt=gt,F={"openclip_b32_3f":st["features"]["clip"].astype(np.float32)}))
    print(name[:30],s,len(st["shots"]),len(gt))
for n,m in MODELS.items():
    M=AutoModel.from_pretrained(m).eval().to(dev); P=AutoImageProcessor.from_pretrained(m)
    for v in vids:
        ims=[Image.open(p).convert("RGB") for p in sorted(Path(v["st"]["thumbs_dir"]).glob("*.jpg"))]; o=[]
        with torch.no_grad():
            for i in range(0,len(ims),32):
                x=P(images=ims[i:i+32],return_tensors="pt").to(dev)
                if "siglip" in m: e=M.get_image_features(**x); e=e if torch.is_tensor(e) else e.pooler_output
                else: e=M(**x).last_hidden_state[:,0]
                o.append(e.float().cpu().numpy())
        v["F"][n]=np.concatenate(o)[:,None]
        assert len(v["F"][n])==len(v["st"]["shots"])
    del M
for v in vids: v["F"]["openclip_b32_1f"]=v["F"]["openclip_b32_3f"][:,1:2]
G=list(itertools.product([.35,.4,.45,.5,.55,.6],[.2,.3,.35,.45],[.65,.75,.85],[0.,.25,.5]))
def counts(v,f,g):
    c=dataclasses.replace(cfg.grouping,abs_threshold=g[0],depth_threshold=g[1],strong_threshold=g[2],clip_floor=g[3])
    S=similarity_matrix(v["F"][f],v["st"]["features"]["color"],c); b=[x.time for x in select_boundaries(cut_scores(S,v["st"]["shots"],c),v["info"].duration,c)]
    r=boundary_prf(b,v["gt"],2.0); return r
def f1(rs): return float(np.mean([r["f1"] for r in rs]))
rep={"note":__doc__,"grid":len(G)}
default=(cfg.grouping.abs_threshold,cfg.grouping.depth_threshold,cfg.grouping.strong_threshold,cfg.grouping.clip_floor)
blank=[i for i,v in enumerate(vids) if v["name"].startswith("video_02") or "النادي" in v["name"] or "سمير وشهير" in v["name"]]
for f in ["openclip_b32_3f","openclip_b32_1f","dinov2_s","dinov2_b","siglip2_b"]:
    T=[[counts(v,f,g) for v in vids] for g in G]; A=np.array([[r["f1"] for r in t] for t in T])
    d=[i for i,v in enumerate(vids) if v["split"]=="dev"]; va=[i for i,v in enumerate(vids) if v["split"]=="val"]
    b=A[:,d].mean(1).argmax(); loo=[A[np.delete(A,i,1).mean(1).argmax(),i] for i in range(len(vids))]
    dr=[counts(v,f,default)["f1"] for v in vids]
    rep[f]=dict(dev=round(A[b,d].mean(),3),val=round(A[b,va].mean(),3),params=G[b],loo_mean=round(float(np.mean(loo)),3),loo=[round(x,3) for x in loo],loo_blank=round(float(np.mean([loo[i] for i in blank])),3),default_params_all=round(float(np.mean(dr)),3),default_dev=round(float(np.mean([dr[i] for i in d])),3),default_val=round(float(np.mean([dr[i] for i in va])),3))
    print(f,rep[f])
json.dump(rep,open(R/"phase0/results/scenes.json","w"),indent=1,ensure_ascii=False)
