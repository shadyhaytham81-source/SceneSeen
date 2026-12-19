"""Scene recognition from simulated phone photos of a TV, on the real indexed keyframes. SIMULATED distortion, not real photos.
Index: representative frames of 8 videos. Queries: frames from a DIFFERENT instant (nearby shot thumbs) are not available as exact GT, so queries
are the indexed shots' frames distorted -> this measures robustness to capture, an OPTIMISTIC bound (same instant). Unknowns: frames of held-out videos."""
import json, time, sys
from pathlib import Path
import numpy as np, cv2, torch
from PIL import Image
R = Path(__file__).resolve().parents[2]; rng = np.random.default_rng(5); OUT = R/"phase0/results"
vd = [d for d in sorted((R/"data/cache").glob("*/commercial/frames_1280")) if len(list(d.glob("*.jpg"))) >= 20]
idx = [p for d in vd[:8] for p in sorted(d.glob("*.jpg"))]; unk = [p for d in vd[8:] for p in sorted(d.glob("*.jpg"))]
print(len(vd), len(idx), len(unk))
def shoot(im, level):
    h, w = im.shape[:2]; m = {0:.0, 1:.06, 2:.14}[level]; H, W = 720, 960
    tv = im.copy().astype(np.float32)
    if level:
        yy, xx = np.mgrid[0:h,0:w]; tv *= 1+.05*level*np.sin(xx*2*np.pi/rng.uniform(3,7)+yy*.3)[...,None]         # moire
        gx, gy = rng.uniform(0,w), rng.uniform(0,h); g = np.exp(-((xx-gx)**2+(yy-gy)**2)/(2*(.12*w)**2)); tv = tv*(1-.35*level*g[...,None])+255*.35*level*g[...,None]
        tv = tv*rng.uniform(.6,1.1)+np.array([rng.uniform(-18,18) for _ in range(3)])*level/2
    tv = np.clip(tv,0,255).astype(np.uint8); bg = np.full((H,W,3), rng.integers(10,90), np.uint8); s = rng.uniform(.62,.92)
    x0, y0 = (W*(1-s))/2, (H-W*s*h/w)/2; q = np.float32([[x0,y0],[W-x0,y0],[W-x0,H-y0],[x0,H-y0]])+np.float32(rng.uniform(-m,m,(4,2)))*np.float32([W*s,W*s*h/w])
    M = cv2.getPerspectiveTransform(np.float32([[0,0],[w,0],[w,h],[0,h]]), q); o = cv2.warpPerspective(tv, M, (W,H), bg.copy(), borderMode=cv2.BORDER_TRANSPARENT)
    if level: o = cv2.GaussianBlur(o,(0,0),.5+level*.6); o = np.clip(o+rng.normal(0,4*level,o.shape),0,255).astype(np.uint8); o = cv2.imdecode(cv2.imencode(".jpg",o,[1,60])[1],1)
    return o
from transformers import AutoModel, AutoImageProcessor
import open_clip
dev = "mps"
def mk(n):
    if n == "openclip_b32":
        m,_,pp = open_clip.create_model_and_transforms("ViT-B-32", pretrained="laion2b_s34b_b79k"); m = m.eval().to(dev)
        return lambda ims: m.encode_image(torch.stack([pp(i) for i in ims]).to(dev)), sum(p.numel() for p in m.parameters())/1e6
    m = AutoModel.from_pretrained(n).eval().to(dev); pr = AutoImageProcessor.from_pretrained(n); sg = "siglip" in n
    if sg: return lambda ims: (lambda o: o if torch.is_tensor(o) else o.pooler_output)(m.get_image_features(**pr(images=ims,return_tensors="pt").to(dev))), sum(p.numel() for p in m.parameters())/1e6
    return lambda ims: m(**pr(images=ims,return_tensors="pt").to(dev)).last_hidden_state[:,0], sum(p.numel() for p in m.parameters())/1e6
def emb(f, ims):
    o=[]
    with torch.no_grad():
        for i in range(0,len(ims),16): o.append(f(ims[i:i+16]).float().cpu().numpy())
    e=np.concatenate(o); return e/np.linalg.norm(e,axis=1,keepdims=True)
pil=lambda a: Image.fromarray(a[...,::-1])
I=[cv2.imread(str(p)) for p in idx]; V=np.array([p.parents[2].name for p in idx]); U=[cv2.imread(str(p)) for p in unk]
qi=rng.choice(len(I),min(200,len(I)),False); ui=rng.choice(len(U),min(100,len(U)),False)
Q={l:[pil(shoot(I[i],l)) for i in qi] for l in (0,1,2)}; N={l:[pil(shoot(U[i],l)) for i in ui] for l in (0,1,2)}; IP=[pil(a) for a in I]
rep={"note":__doc__,"index_frames":len(I),"queries":len(qi),"unknown":len(ui)}
for n in ["openclip_b32","facebook/dinov2-small","facebook/dinov2-base","google/siglip2-base-patch16-224"]:
    try: f,pm=mk(n)
    except Exception as e: rep[n]=f"not evaluated: {e}"; print(n,e); continue
    E=emb(f,IP); t=time.time(); emb(f,Q[0][:1]); emb(f,Q[0][:1]); lat=(time.time()-t)/2; rep[n]={"params_m":round(pm,1),"latency_single_s":round(lat,3)}
    for l in (0,1,2):
        S=emb(f,Q[l])@E.T; a=S.argmax(1); t5=np.argsort(-S,1)[:,:5]; top1=float((a==qi).mean()); near=float((V[a]==V[qi]).mean()); smax=S.max(1); nu=(emb(f,N[l])@E.T).max(1)
        th=np.quantile(nu,.95); rep[n][f"level{l}"]=dict(exact_shot_top1=round(top1,3),top5=round(float((t5==qi[:,None]).any(1).mean()),3),right_video=round(near,3),known_kept_at_5pct_false_accept=round(float(((smax>th)&(a==qi)).mean()),3))
    print(n,rep[n]); del f; torch.mps.empty_cache()
json.dump(rep,open(OUT/"recog.json","w"),indent=1)
