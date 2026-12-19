import json
from pathlib import Path
O=Path(__file__).resolve().parents[1]/"results"
def iou(a,b):
    w=max(0,min(a[2],b[2])-max(a[0],b[0])); h=max(0,min(a[3],b[3])-max(a[1],b[1])); i=w*h
    return i/((a[2]-a[0])*(a[3]-a[1])+(b[2]-b[0])*(b[3]-b[1])-i+1e-9)
R={}
for n in ["owlv2","dfine_l","dfine_s","yolos_fp","mmgdino_t","llmdet_t","gdino_t"]:
    a=json.load(open(O/f"det_{n}.json")); c=json.load(open(O/f"det_{n}_cpu.json")); ok=tot=0
    for x,y in zip(a["dets"],c["dets"]):
        for g,s,b in y:
            tot+=1; ok+=any(g==h and iou(b,d)>.9 and abs(s-t)<.05 for h,t,d in x)
    thin=lambda q: sum((b[2]-b[0])<.012 and (b[3]-b[1])>.2 for d in q["dets"] for _,_,b in d)
    R[n]=dict(cpu_boxes=tot,mps_boxes=sum(map(len,a["dets"])),cpu_boxes_reproduced_on_mps=round(ok/max(1,tot),3),thin_mps=thin(a),thin_cpu=thin(c),warm_mps=a["warm_median_s"],warm_cpu=c["warm_median_s"])
json.dump(R,open(O/"mps_parity.json","w"),indent=1)
for k,v in R.items(): print(k,v)
