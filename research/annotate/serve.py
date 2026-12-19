"""Local human annotation tool (no network, no accounts). Run: python phase0/annotate/serve.py [port]  -> http://127.0.0.1:8798
Two tasks: object boxes (right / wrong / unsure, then count missed objects) and same-object pairs. Blind: no model names, no AI labels shown.
Every answer is saved at once to phase0/data/human/<task>_<annotator>.json. AI labels are never read or overwritten."""
import json, re, sys, random
from pathlib import Path
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse
import uvicorn
P0=Path(__file__).resolve().parents[1]; R=P0.parent; H=P0/"data/human"; H.mkdir(parents=True,exist_ok=True)
pool=json.load(open(P0/"results/det_pool.json")); pairs=json.load(open(P0/"data/pairs.json"))["pairs"]
CR=R/"data/study/product_matching/crops"
tasks={"boxes":[{"key":f"f{f}_b{i}","img":f"/frame/{f}","label":c["g"],"box":c["b"]} for f,cl in enumerate(pool["pool"]) for i,c in enumerate(cl)]+[{"key":f"f{f}_missed","img":f"/frame/{f}","missed":True} for f in range(len(pool["frames"]))]+[{"key":f"f{f}_same","img":f"/frame/{f}","same":f} for f in range(len(pool["frames"]))],
       "pairs":[{"key":p["id"],"a":f"/crop/{p['a']}","b":f"/crop/{p['b']}","label":p["type"]} for p in pairs]}
def path(task,who):
    if task not in tasks or not re.fullmatch(r"[a-z0-9_-]{1,30}",who): raise HTTPException(400)
    return H/f"{task}_{who}.json"
def load(p): return json.loads(p.read_text()) if p.exists() else {}
GROUPS=["top","trousers","footwear","hat","watch","eyewear","bag","jewelry","phone","laptop","headphones","tv","camera","vehicle","container","cup","seat","table","bed","lamp","appliance","food_pack","cosmetics"]
def valid(task,key,v):
    if task=="pairs": return v in ("S","D","U")
    if key.endswith("_missed"): return all(re.fullmatch(r"([a-z_]+):([1-9]\d?)",x) and x.split(":")[0] in GROUPS for x in v.split()) 
    if key.endswith("_same"): return all(re.fullmatch(r"\d+(=\d+)+",x) for x in v.split())
    return v in ("right","wrong","unsure")
app=FastAPI()
from starlette.middleware.trustedhost import TrustedHostMiddleware
app.add_middleware(TrustedHostMiddleware,allowed_hosts=["127.0.0.1","localhost"])
@app.get("/frame/{i}")
def frame(i:int):
    if not 0<=i<len(pool["frames"]): raise HTTPException(404)
    return FileResponse(R/pool["frames"][i])
@app.get("/crop/{c}")
def crop(c:str):
    if not re.fullmatch(r"[0-9a-f]{12}",c): raise HTTPException(404)
    f=next(CR.glob(c+".*"),None)
    if not f: raise HTTPException(404)
    return FileResponse(f)
@app.get("/t/{task}/{who}")
def get(task:str,who:str):
    d=load(path(task,who)); t=list(tasks[task])
    if task=="pairs": random.Random(who).shuffle(t)
    return {"items":t,"done":d}
@app.post("/t/{task}/{who}")
async def put(task:str,who:str,req:Request):
    if req.headers.get("content-type","").split(";")[0]!="application/json": raise HTTPException(415)
    o=req.headers.get("origin")
    if o and o!=f"http://{req.headers.get('host')}": raise HTTPException(403)
    p=path(task,who)
    try: b=await req.json(); key=b["key"]; val=str(b["value"]).strip().lower() if task=="boxes" else str(b["value"])
    except Exception: raise HTTPException(400)
    if key not in {x["key"] for x in tasks[task]} or len(val)>200 or not valid(task,key,val): raise HTTPException(400)
    d=load(p); d[key]=val; t=p.with_suffix(".tmp"); t.write_text(json.dumps(d,indent=0)); t.replace(p); return {"n":len(d)}
PAGE="""<!doctype html><meta charset=utf-8><title>SceneSeen annotation</title><style>body{font:15px system-ui;background:#14161a;color:#eee;margin:18px}.im{position:relative;display:inline-block;max-width:1000px}.im img{width:100%;display:block}.bx{position:absolute;border:3px solid #ffd60a;box-shadow:0 0 0 1px #000}button,input,select{font:inherit;padding:8px 14px;margin:4px}.p img{height:380px;margin:6px;vertical-align:top}</style>
<div><select id=task><option value=boxes>Object boxes</option><option value=pairs>Same object?</option></select><input id=who placeholder="your name (a-z)"><button id=go>Start / resume</button> <span id=st></span></div><h3 id=q></h3><div id=v></div><div id=b></div>
<script>const G=__G__;let I=[],D={},k=0,T,W;const $=i=>document.getElementById(i);
async function start(){T=$('task').value;W=$('who').value.toLowerCase();let r=await fetch(`/t/${T}/${W}`);if(!r.ok){$('st').textContent='Enter a name (a-z, 0-9)';return}r=await r.json();I=r.items;D=r.done;k=I.findIndex(x=>!(x.key in D));if(k<0)k=I.length;show()}
function show(){$('st').textContent=`${Object.keys(D).length} / ${I.length} done`;if(k>=I.length){$('q').textContent='Finished. Thank you.';$('v').innerHTML='';$('b').innerHTML='';return}
const x=I[k];let o;if(x.missed||('same' in x)){let h='';if('same' in x){const rt=I.filter(y=>y.box&&y.key.startsWith(`f${x.same}_b`)&&D[y.key]=='right');$('q').textContent='Boxes you marked right. If several are the SAME object, join their numbers, e.g. "3=7 2=9". Leave empty if none.';h=rt.map(y=>{const c=y.box.map(v=>v*100);return `<div class=bx style="left:${c[0]}%;top:${c[1]}%;width:${c[2]-c[0]}%;height:${c[3]-c[1]}%"><b style="background:#000">${y.key.split('_b')[1]} ${y.label}</b></div>`}).join('')}else $('q').textContent='Clearly visible commercial objects that NO box covered, e.g. "top:2 cup:1". Leave empty if none. Types: '+G;$('v').innerHTML=`<div class=im><img src="${x.img}">${h}</div>`;$('b').innerHTML='<input id=n size=40><button onclick="save(document.getElementById(\\'n\\').value)">Save</button><button onclick="if(k>0){k--;show()}">Back</button>';$('n').focus();return}
if(T=='pairs'){$('q').textContent=`Are these the SAME physical ${x.label}?`;$('v').innerHTML=`<div class=p><img src="${x.a}"><img src="${x.b}"></div>`;o=[['S','1 Same'],['D','2 Different'],['U','3 Cannot tell']]}
else{$('q').textContent=`Is the yellow box a "${x.label}", and does the box fit it?`;const b=x.box.map(v=>v*100);$('v').innerHTML=`<div class=im><img src="${x.img}"><div class=bx style="left:${b[0]}%;top:${b[1]}%;width:${b[2]-b[0]}%;height:${b[3]-b[1]}%"></div></div>`;o=[['right','1 Right'],['wrong','2 Wrong'],['unsure','3 Unsure']]}
$('b').innerHTML=o.map(z=>`<button onclick="save('${z[0]}')">${z[1]}</button>`).join('')+'<button onclick="if(k>0){k--;show()}">Back</button>'}
async function save(v){const x=I[k];const r=await fetch(`/t/${T}/${W}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:x.key,value:v})});if(!r.ok){$('st').textContent='NOT SAVED';return}D[x.key]=v;k++;show()}
$('go').onclick=start;onkeydown=e=>{if(e.target.tagName=='INPUT')return;const i='123'.indexOf(e.key);if(i>=0){const b=$('b').querySelectorAll('button');if(b[i])b[i].click()}}</script>"""
@app.get("/",response_class=HTMLResponse)
def home(): return PAGE.replace('__G__',json.dumps(' '.join(GROUPS)))
if __name__=="__main__": uvicorn.run(app,host="127.0.0.1",port=int(sys.argv[1]) if len(sys.argv)>1 else 8798,log_level="warning")
