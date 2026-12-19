import json, random
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
R = Path(__file__).resolve().parents[2]; OUT = R/"phase0/results"; N = ["owlv2","gdino_t","llmdet_t","yolos_fp","dfine_l","dfine_s"]
TOP = 7
def iou(a,b):
    w=max(0,min(a[2],b[2])-max(a[0],b[0])); h=max(0,min(a[3],b[3])-max(a[1],b[1])); i=w*h
    return i/((a[2]-a[0])*(a[3]-a[1])+(b[2]-b[0])*(b[3]-b[1])-i+1e-9)
def nms(d):
    o=[]
    for x in sorted(d,key=lambda x:-x[1]):
        if all(x[0]!=y[0] or iou(x[2],y[2])<.6 for y in o): o.append(x)
    return o
D = {n: json.load(open(OUT/f"det_{n}.json")) for n in N}; F = D["owlv2"]["frames"]
pool=[]; rng=random.Random(3)
for fi,f in enumerate(F):
    cl=[]
    for n in N:
        for g,s,b in nms(D[n]["dets"][fi])[:TOP]:
            for c in cl:
                if c["g"]==g and iou(c["b"],b)>=.5: break
            else: cl.append({"g":g,"b":b})
    rng.shuffle(cl); pool.append(cl)
json.dump({"frames":F,"pool":pool,"top":TOP},open(OUT/"det_pool.json","w")); print([len(c) for c in pool], sum(map(len,pool)))
C=["#ff3b30","#34c759","#0a84ff","#ffd60a","#ff2dd5","#00e5ff","#ff9500","#b4ff00"]
ft=ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc",22); P=Path("/private/tmp/claude-501/pool"); P.mkdir(exist_ok=True)
for fi,f in enumerate(F):
    im=Image.open(f).convert("RGB"); W,H=im.size; d=ImageDraw.Draw(im)
    for k,c in enumerate(pool[fi]):
        x=[c["b"][0]*W,c["b"][1]*H,c["b"][2]*W,c["b"][3]*H]; col=C[k%8]; d.rectangle(x,outline=col,width=3)
        tx=f"{k} {c['g']}"; tw=d.textlength(tx,font=ft); px=min(max(0,x[0]+4),W-tw); py=min(max(0,x[1]+3+(k%4)*24),H-24); d.rectangle([px-2,py,px+tw+2,py+23],fill="black"); d.text((px,py),tx,fill=col,font=ft)
    im.save(P/f"{fi:02d}.jpg",quality=80)
