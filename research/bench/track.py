"""Within-shot tracking proxy. No tracking GT exists, so MOTA/IDF1/ID-switches are NOT evaluated. Measures fragmentation and the value of time."""
import json, subprocess, sys, time
from pathlib import Path
import numpy as np, torch
from PIL import Image
from scipy.optimize import linear_sum_assignment
R=Path(__file__).resolve().parents[2]; sys.path.insert(0,str(R)); sys.path.insert(0,str(R/"phase0/bench"))
from sceneseen.media import ffmpeg_exe
import transformers as T
src=(R/"phase0/bench/detect_run.py").read_text(); ns={}
exec("T2G={}\n"+src[src.index("O = {"):src.index("def main")],ns); O=ns["O"]
M="ustc-community/dfine-large-obj365"; P=T.AutoImageProcessor.from_pretrained(M); m=T.AutoModelForObjectDetection.from_pretrained(M).eval().to("mps"); id2=m.config.id2label
rng=np.random.default_rng(4); W,H=1280,720; FPS=5
def frames(p,a,b):
    r=subprocess.run([ffmpeg_exe(),"-v","error","-ss",str(a+.1),"-i",str(p),"-t",str(b-a-.2),"-vf",f"fps={FPS},scale={W}:{H}","-f","rawvideo","-pix_fmt","rgb24","-"],capture_output=True).stdout
    k=len(r)//(W*H*3); return np.frombuffer(r[:k*W*H*3],np.uint8).reshape(k,H,W,3)
def iou(a,b):
    w=max(0,min(a[2],b[2])-max(a[0],b[0])); h=max(0,min(a[3],b[3])-max(a[1],b[1])); i=w*h
    return i/((a[2]-a[0])*(a[3]-a[1])+(b[2]-b[0])*(b[3]-b[1])-i+1e-9)
def link(seq,hi,lo,maxgap):
    tr=[]
    for t,d in enumerate(seq):
        act=[k for k in tr if t-k["t"][-1]<=maxgap]; used=set(); done=set()
        for lohi in ([hi,1.1],[lo,hi]):
            ds=[i for i,x in enumerate(d) if lohi[0]<=x[1]<lohi[1]]; ks=[k for k in act if id(k) not in used]
            if ds and ks:
                C=np.array([[1-iou(k["b"][-1],d[i][2]) if k["g"]==d[i][0] else 9 for i in ds] for k in ks])
                for a,b in zip(*linear_sum_assignment(C)):
                    if C[a,b]<.7: k=ks[a]; k["t"].append(t); k["b"].append(d[ds[b]][2]); k["s"].append(d[ds[b]][1]); used.add(id(k)); done.add(ds[b])
            if lohi[0]==hi:
                for i in ds:
                    if i not in done: n=dict(g=d[i][0],t=[t],b=[d[i][2]],s=[d[i][1]]); tr.append(n); used.add(id(n))
    return tr
rows=[]; nf=0; t0=0.0
for d in sorted((R/"data/cache").iterdir()):
    f=d/"result.json"; v=R/"data/uploads"/f"{d.name}.mp4"
    if not f.exists() or not v.exists(): continue
    sh=[s for s in json.loads(f.read_text())["debug"]["shots"] if 4<=s["end"]-s["start"]<=10]
    if not sh: continue
    for s in [sh[i] for i in rng.choice(len(sh),min(2,len(sh)),False)]:
        F=frames(v,s["start"],s["end"]); seq=[]; t=time.time()
        for fr in F:
            x=P(images=Image.fromarray(fr),return_tensors="pt").to("mps")
            with torch.no_grad(): r=P.post_process_object_detection(m(**x),threshold=.2,target_sizes=torch.tensor([[H,W]]))[0]
            seq.append([(O[id2[int(l)]],float(c),b.tolist()) for l,c,b in zip(r["labels"],r["scores"],r["boxes"]) if id2[int(l)] in O])
        t0+=time.time()-t; nf+=len(F); mid=seq[len(seq)//2]
        A=link(seq,.5,.5,1); B=link(seq,.5,.2,5); n3=lambda q:[k for k in q if len(k["t"])>=3]
        rows.append(dict(video=d.name,frames=len(F),greedy=len(A),byte=len(B),greedy_single=sum(len(k["t"])==1 for k in A),byte_single=sum(len(k["t"])==1 for k in B),stable=len(n3(B)),mid_frame_ge50=sum(x[1]>=.5 for x in mid),stable_not_in_mid=sum(1 for k in n3(B) if not any(x[0]==k["g"] and x[1]>=.5 and any(abs(tt-len(seq)//2)<=0 and iou(b,x[2])>.5 for tt,b in zip(k["t"],k["b"])) for x in mid))))
T_={k:int(sum(r[k] for r in rows)) for k in rows[0] if k!="video"}
rep=dict(note=__doc__,detector=M,fps=FPS,shots=len(rows),totals=T_,sec_per_frame=round(t0/nf,3)); json.dump({**rep,"rows":rows},open(R/"phase0/results/track.json","w"),indent=1); print(rep)
