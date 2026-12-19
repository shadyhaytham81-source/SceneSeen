"""Shot-boundary benchmark with EXACT ground truth: real footage interiors joined with known transitions.
Interiors come from the middle of TransNetV2 shots >= 3.5 s (1 s margin), so clip-internal false positives favour
TransNetV2 slightly; the joins themselves do not. Joins use two shots of the SAME video (harder, realistic)."""
import json, subprocess, sys, time
from pathlib import Path
import numpy as np, cv2
R = Path(__file__).resolve().parents[2]; sys.path.insert(0, str(R))
import imageio_ffmpeg
from sceneseen.config import load_config
from sceneseen.media import ffmpeg_exe
OUT = R/"phase0/results"; W, H, FPS = 640, 360, 25
rng = np.random.default_rng(11)
def clip(path, t, n):
    p = subprocess.run([ffmpeg_exe(), "-v","error","-ss",f"{t:.3f}","-i",str(path),"-frames:v",str(n),"-vf",f"fps={FPS},scale={W}:{H}","-f","rawvideo","-pix_fmt","rgb24","-"],capture_output=True).stdout
    a = np.frombuffer(p, np.uint8); k = len(a)//(W*H*3); return a[:k*W*H*3].reshape(k,H,W,3)
vids = []
for d in sorted((R/"data/cache").iterdir()):
    if not (d/"result.json").exists() or not (d/"upload.json").exists(): continue
    r = json.loads((d/"result.json").read_text()); v = R/"data/uploads"/f"{d.name}.mp4"
    if not v.exists() or r["duration"] < 120: continue
    sh = [(s.get("start"), s.get("end")) for s in r["debug"]["shots"]]
    sh = [(a+1.0, b-1.0) for a, b in sh if b-a >= 4.2]
    if len(sh) >= 8: vids.append((d.name, v, sh))
print(len(vids), "videos", [len(x[2]) for x in vids])
kinds = ["cut"]*100 + ["dissolve"]*40 + ["fade"]*40 + ["none"]*0
rng.shuffle(kinds)
frames, gt, seg_n = [], [], []
pos = 0
out = OUT/"shots_synth.mp4"
enc = subprocess.Popen([ffmpeg_exe(),"-v","error","-y","-f","rawvideo","-pix_fmt","rgb24","-s",f"{W}x{H}","-r",str(FPS),"-i","-","-c:v","libx264","-crf","20","-pix_fmt","yuv420p",str(out)],stdin=subprocess.PIPE)
def rd(vid):
    a, b = vid[2][rng.integers(len(vid[2]))]; n = int(min(b-a, rng.uniform(2.2, 3.6))*FPS); return clip(vid[1], rng.uniform(a, max(a, b-n/FPS)), n)
prev = None; i = 0
while i < len(kinds):
    v = vids[rng.integers(len(vids))]
    a, b = rd(v), rd(v)
    if len(a) < 50 or len(b) < 50: continue
    k = kinds[i]; i += 1
    # each item = A | transition | B ; items are separated by a plain cut (also ground truth)
    if pos: gt.append({"frame": pos, "kind": "cut_crossvideo", "len": 0})
    if k == "cut":
        seq = np.concatenate([a, b]); gt.append({"frame": pos+len(a), "kind": "cut", "len": 0})
    elif k == "dissolve":
        L = int(rng.integers(10, 26)); w = np.linspace(0,1,L)[:,None,None,None]
        mid = (a[-L:]*(1-w)+b[:L]*w).astype(np.uint8); seq = np.concatenate([a[:-L], mid, b[L:]]); gt.append({"frame": pos+len(a)-L, "kind": "dissolve", "len": L})
    else:
        L = int(rng.integers(8, 16)); w = np.linspace(1,0,L)[:,None,None,None]
        seq = np.concatenate([a[:-L], (a[-L:]*w).astype(np.uint8), (b[:L]*w[::-1]).astype(np.uint8), b[L:]]); gt.append({"frame": pos+len(a)-L, "kind": "fade", "len": 2*L})
    enc.stdin.write(seq.tobytes()); pos += len(seq)
enc.stdin.close(); enc.wait()
json.dump({"fps":FPS,"frames":pos,"gt":gt}, open(OUT/"shots_synth_gt.json","w"))
print("frames", pos, "transitions", len(gt))
def score(cuts, tol=8):
    res = {}; used = set()
    for kind in ["cut","cut_crossvideo","dissolve","fade"]:
        g = [x for x in gt if x["kind"]==kind]; hit = 0
        for x in g:
            lo, hi = x["frame"]-tol, x["frame"]+x["len"]+tol
            c = [c for c in cuts if lo <= c <= hi]
            if c: hit += 1; used.update(c)
        res[kind] = [hit, len(g)]
    fp = len([c for c in cuts if c not in used]); tp = sum(v[0] for v in res.values()); n = sum(v[1] for v in res.values())
    p = tp/(tp+fp); r = tp/n
    return {"recall_by_kind": res, "false_positives": fp, "precision": round(p,4), "recall": round(r,4), "f1": round(2*p*r/(p+r),4)}
R_ = {}
t = time.time()
from transnetv2_pytorch import TransNetV2
import torch
m = TransNetV2(); m.eval()
cap = cv2.VideoCapture(str(out)); fr = []
while True:
    ok, f = cap.read()
    if not ok: break
    fr.append(cv2.resize(cv2.cvtColor(f, cv2.COLOR_BGR2RGB), (48,27)))
np.save("/private/tmp/claude-501/synth48.npy", np.array(fr))
