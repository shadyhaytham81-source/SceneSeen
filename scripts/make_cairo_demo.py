"""Build "The Cairo Hour (demo)": a fictional HD episode from the launch film's stock footage (Pexels licence: free, commercial use, may be modified).

    python scripts/make_cairo_demo.py [folder with the film's assets]      default: ~/Developer/sceneseen-launch-video/assets
Writes data/synthetic/cairo_hour_demo.mp4 (never in Git). Then: python -m backend demo-cairo"""
import subprocess
import sys
from pathlib import Path

R = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(R))
from sceneseen.media import ffmpeg_exe  # noqa: E402

A = Path(sys.argv[1] if len(sys.argv) > 1 else "~/Developer/sceneseen-launch-video/assets").expanduser() / "video"
# scene by scene: (clip, start, seconds); two takes are intercut inside a scene like a real edit
CUTS = [("series_tee_track", 0.2, 3.2), ("series_tee_dark", 0.4, 3.4), ("series_tee_track", 3.6, 3.6), ("series_tee_dark", 4.0, 3.8),
        ("series_jacket_car", 0.3, 4.2), ("series_jacket_incar", 0.3, 3.2), ("series_jacket_car", 5.0, 3.6), ("series_jacket_incar", 3.6, 3.2), ("series_jacket_car", 8.8, 3.4),
        ("m_sunglasses", 1.0, 4.0), ("m_sunglasses", 9.0, 4.0), ("m_sunglasses", 15.0, 4.0),
        ("m_living", 0.5, 4.2), ("m_living", 7.0, 4.0), ("m_watch", 1.0, 3.8), ("m_watch", 9.0, 3.8),
        ("m_sneakers", 0.4, 4.4), ("m_sneakers", 5.4, 4.4)]
out = R / "data/synthetic/cairo_hour_demo.mp4"
out.parent.mkdir(parents=True, exist_ok=True)
args, chain = [], ""
for i, (c, s, d) in enumerate(CUTS):
    f = A / f"{c}.mp4"
    if not f.exists():
        sys.exit(f"missing {f}")
    args += ["-ss", str(s), "-t", str(d), "-i", str(f)]
    chain += f"[{i}:v]scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,fps=25,setsar=1,format=yuv420p[v{i}];"
chain += "".join(f"[v{i}]" for i in range(len(CUTS))) + f"concat=n={len(CUTS)}:v=1:a=0[v]"
subprocess.run([ffmpeg_exe(), "-v", "error", "-y", *args, "-filter_complex", chain, "-map", "[v]", "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-movflags", "+faststart", str(out)], check=True)
print(out, f"{sum(d for *_, d in CUTS):.0f} s")
