"""Score shot detectors on results/shots_synth.mp4 (exact GT). Run after shots.py."""
import json, sys, time
from pathlib import Path
import numpy as np, torch, resource
R = Path(__file__).resolve().parents[2]; sys.path.insert(0, str(R))
from sceneseen.shots import predictions_to_cuts, merge_short_shots
OUT = R/"phase0/results"; g = json.load(open(OUT/"shots_synth_gt.json")); gt = g["gt"]; v = str(OUT/"shots_synth.mp4")
def score(cuts, tol=8):
    res, used = {}, set()
    tp = 0
    for k in ["cut", "cut_crossvideo", "dissolve", "fade"]:
        hit = 0
        G = [x for x in gt if x["kind"] == k]
        for x in G:
            c = [c for c in cuts if x["frame"]-tol <= c <= x["frame"]+x["len"]+tol]
            hit += bool(c); used.update(c)
        res[k] = f"{hit}/{len(G)}"; tp += hit
    fp = len([c for c in cuts if c not in used]); p = tp/max(1, tp+fp); r = tp/len(gt)
    return dict(recall_by_kind=res, fp=fp, P=round(p,4), R=round(r,4), F1=round(2*p*r/(p+r),4))
rep = {"n_transitions": len(gt), "frames": g["frames"], "tolerance_frames": 8,
       "caveat": "synthetic transitions on real footage; clip interiors come from TransNetV2 shots so FALSE POSITIVES favour TransNetV2; only recall is unbiased. 0.4 s short-shot merge applied to all."}
fr = np.load("/private/tmp/claude-501/synth48.npy")
from transnetv2_pytorch import TransNetV2
for dev in ["cpu", "mps"]:
    t = time.time(); m = TransNetV2(device=dev); load = time.time()-t
    t = time.time()
    with torch.no_grad(): s, _ = m.predict_frames(torch.from_numpy(fr).to(m.device), quiet=True)
    dt = time.time()-t; pred = s.cpu().numpy()
    for th in ([.3,.5,.7] if dev=="cpu" else [.5]):
        rep[f"transnetv2_{dev}_{th}"] = {**score(merge_short_shots(predictions_to_cuts(pred, th), len(fr), 10)), "infer_s": round(dt,2), "fps": round(len(fr)/dt), "load_s": round(load,2)}
from scenedetect import detect, AdaptiveDetector, ContentDetector, HashDetector, HistogramDetector, ThresholdDetector
for n, d in {"psd_adaptive_3.0": AdaptiveDetector(3.0), "psd_adaptive_2.0": AdaptiveDetector(2.0), "psd_content_27": ContentDetector(27), "psd_hash": HashDetector(), "psd_histogram": HistogramDetector()}.items():
    t = time.time(); sc = detect(v, d); dt = time.time()-t
    cuts = [s[0].frame_num for s in sc[1:]]
    rep[n] = {**score(merge_short_shots(cuts, len(fr), 10)), "infer_s": round(dt,2), "fps": round(len(fr)/dt)}
rep["peak_rss_mb"] = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1e6)
json.dump(rep, open(OUT/"shots.json","w"), indent=1); print(json.dumps(rep, indent=1))
