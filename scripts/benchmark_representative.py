"""Compare cold representative video analysis using separate caches and model processes. KEEP_PADDING=1 times the detector on full squares."""

import argparse
import json
import os
import resource
import subprocess
import sys
import tempfile
from contextlib import redirect_stdout
from dataclasses import replace
from pathlib import Path
from time import perf_counter


def measure(video: Path, batch: int, device: str, shot_device: str) -> dict:
    # backend initializes the local Hugging Face cache used by the Studio worker.
    from PIL import Image

    from backend.services import ai
    from sceneseen.commercial import analysis, taxonomy
    from sceneseen.commercial.detector import get_detector
    from sceneseen.commercial.frames import frame_name
    from sceneseen.commercial.relevance import commercial_relevance, hidden_reason
    from sceneseen.config import load_config
    from sceneseen.media import probe
    from sceneseen.pipeline import analyze, load_stage_outputs, unique_shots_for

    class CountedDetector:
        calls = 0

        def __init__(self, config):
            self.inner = get_detector(config.detector, config.device, config.store_threshold, config.batch_size)

        def detect(self, images, prompts):
            self.calls += 1
            return self.inner.detect(images, prompts)

        def detect_frames(self, images, prompts):
            self.calls += 1
            return (self.inner.detect if os.environ.get("KEEP_PADDING") else self.inner.detect_frames)(images, prompts)

        def describe(self):
            return self.inner.describe()

    with tempfile.TemporaryDirectory(prefix="sceneseen-representative-") as cache:
        cfg = load_config()
        cfg = replace(cfg, paths=replace(cfg.paths, cache_dir=Path(cache)),
                      shots=replace(cfg.shots, transnet_device=shot_device),
                      commercial=replace(cfg.commercial, batch_size=batch, device=device))
        detector = CountedDetector(cfg.commercial)
        now = perf_counter()
        result = analyze(video, cfg)
        info = probe(video)
        stage = load_stage_outputs(cfg, info)
        shots, scenes = stage["shots"], result["scenes"]
        unique = unique_shots_for(cfg, info, stage, scenes)
        segmentation_seconds = perf_counter() - now
        rec = analysis.analyze(stage["cache"].dir, info, shots, scenes, unique, cfg.commercial,
                               clip=stage["features"]["clip"],
                               clip_model=(cfg.features.model, cfg.features.pretrained),
                               cache_root=cfg.paths.cache_dir, detector=detector, include_detections=True)
        if rec["status"] != "ready":
            raise RuntimeError(rec["reason"] or rec["status"])
        crop_started = perf_counter()
        repeat_counts = {u["representative_shot_id"]: len(u["occurrences"])
                         for sc in unique["scenes"] for u in sc["unique"]}
        frames = stage["cache"].dir / "commercial" / f"frames_{cfg.commercial.frame_long_side}"
        crops, rows = [], []
        for shot, detections in rec["detections"].items():
            with Image.open(frames / frame_name(shot, cfg.commercial.frame_positions[0])) as frame:
                rgb = frame.convert("RGB")
                for hit in detections:
                    obj = taxonomy.OBJECTS[hit.type_id]
                    relevance, _ = commercial_relevance(obj, hit.box, repeat_counts[shot])
                    if not hidden_reason(obj, hit.score, hit.box, relevance, cfg.commercial):
                        crops.append(ai.crop(rgb, hit.box))
                        rows.append([shot, hit.type_id, hit.score, hit.box])
        crop_seconds = perf_counter() - crop_started
        embed_started = perf_counter()
        for i in range(0, len(crops), 64):
            ai.embed_products(crops[i:i + 64])
        stop = perf_counter()
        return {"batch": batch, "shot_device": shot_device, "model": rec["model"], "device": detector.inner.device,
                "total_seconds": stop - now, "segmentation_seconds": segmentation_seconds,
                "segmentation": result["debug"]["timings"], "commercial": rec["timings"],
                "crop_seconds": crop_seconds, "embed_seconds": stop - embed_started,
                "peak_rss_gb": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / (1e9 if sys.platform == "darwin" else 1e6),
                "scenes": [[s["start_seconds"], s["end_seconds"]] for s in scenes],
                "shots": len(shots), "frames": rec["summary"]["frames_analysed"], "calls": detector.calls,
                "detections": sorted(rows)}


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("video", type=Path)
    p.add_argument("--batches", type=int, nargs="+", default=[4, 8])
    p.add_argument("--device", default="auto")
    p.add_argument("--shot-device", nargs="+", default=["auto"], help="TransNetV2 devices to compare, e.g. cpu auto")
    p.add_argument("--repeats", type=int, default=1)
    p.add_argument("--sample", type=int, help=argparse.SUPPRESS)
    opts = p.parse_args()
    if min(opts.batches) < 1 or opts.repeats < 1 or (opts.sample is not None and opts.sample < 1):
        p.error("batch sizes and repeat count must be positive")
    if not opts.video.is_file():
        p.error("video must be an existing regular file")
    if opts.sample is not None:
        with redirect_stdout(sys.stderr):
            result = measure(opts.video.resolve(), opts.sample, opts.device, opts.shot_device[0])
        print(json.dumps(result))
        return
    # Each measurement has its own empty cache and newly loaded models.
    env = dict(os.environ, HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1")
    env["PYTHONPATH"] = str(Path(__file__).resolve().parents[1])
    if os.environ.get("PYTHONPATH"):
        env["PYTHONPATH"] += os.pathsep + os.environ["PYTHONPATH"]
    for retry in range(opts.repeats):
        runs = [(batch, shot) for batch in opts.batches for shot in opts.shot_device]
        for batch, shot in runs[::1 if retry % 2 == 0 else -1]:
            subprocess.run([sys.executable, __file__, str(opts.video.resolve()), "--sample", str(batch),
                            "--device", opts.device, "--shot-device", shot], env=env, check=True)


if __name__ == "__main__":
    main()

