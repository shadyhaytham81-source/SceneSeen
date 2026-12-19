"""Bounded downloads for Phase 0 candidates. Stops if free disk would fall under 4 GB. Only Apache/MIT/permissive cards."""
import shutil, time
from huggingface_hub import HfApi, snapshot_download
api = HfApi()
C = ["valentinafevu/yolos-fashionpedia", "ustc-community/dfine-large-obj365", "ustc-community/dfine-small-obj365",
     "openmmlab-community/mm_grounding_dino_tiny_o365v1_goldg_v3det", "iSEE-Laboratory/llmdet_tiny", "google/siglip2-base-patch16-224"]
for m in C:
    try:
        i = api.model_info(m, files_metadata=True)
        fs = {s.rfilename: s.size or 0 for s in i.siblings}
        st = [f for f in fs if f.endswith(".safetensors")]
        pats = ["*.json", "*.txt", "*.model"] + (st[:4] if st else ["pytorch_model.bin"])
        size = sum(fs[f] for f in st[:4]) if st else fs.get("pytorch_model.bin", 0)
        free = shutil.disk_usage("/").free
        print(m, i.sha[:10], "license:", (i.card_data or {}).get("license"), f"{size/1e6:.0f} MB", "modified", str(i.last_modified)[:10], f"free {free/1e9:.1f} GB", flush=True)
        if free - size < 4e9: print("  SKIP disk", flush=True); continue
        t = time.time(); snapshot_download(m, allow_patterns=pats); print("  OK", round(time.time()-t), "s", flush=True)
    except Exception as e: print("  FAILED", m, type(e).__name__, str(e)[:160], flush=True)
