"""Browser end-to-end tests of the whole product: scratch database, real API, real AI models, real website.

    python scripts/e2e.py [playwright args]     (needs data/synthetic/synthetic_tos.mp4 and Playwright's chromium)
Everything it creates lives in a temporary directory and is removed afterwards. Ports 8010 and 3010."""
import json
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

R = Path(__file__).resolve().parents[1]
tmp = Path(tempfile.mkdtemp(prefix="sceneseen-e2e-", dir="/tmp"))
API, WEB = "http://localhost:8010", "http://localhost:3010"
VIEWER = os.environ.setdefault("E2E_VIEWER_PORT", "8081")        # another port while a phone preview holds 8081
env = os.environ | {"SCENESEEN_VAR": str(tmp), "DATABASE_URL": "", "RATE_LIMIT": "0", "PORT": "8010", "API_URL": API, "WEB_URL": WEB, "NEXT_PUBLIC_API_URL": API,
                    "NEXT_PUBLIC_WEB_URL": WEB, "NEXT_DIST": ".next-e2e", "HF_HUB_OFFLINE": "1", "PYTHONWARNINGS": "ignore"}
env.update(CORS_ORIGINS=WEB + f",http://localhost:{VIEWER}", AUTH_PROVIDER="local", STORAGE="local", SCENESEEN_OWNER_SETUP="0", SCENESEEN_PREVIEW_ACCOUNTS="")
video = Path(os.environ.get("E2E_VIDEO", R / "data/synthetic/synthetic_tos.mp4"))
pw = secrets.token_urlsafe(12)
seed = f'''
import os
from backend.db.session import migrate, session_scope
from backend.db.models import *
from backend.auth import hash_password
migrate()
with session_scope() as db:
    u = {{k: User(email=k + "@e2e.test", name=k.title(), role=r, password_hash=hash_password({pw!r})) for k, r in
         dict(admin="admin", verifier="verifier", producer="viewer", stylist="viewer", partner="viewer").items()}}
    db.add_all(u.values())
    p = Organization(kind="production", name="E2E Films", slug="e2e-films", status="approved"); db.add(p); db.flush()
    db.add_all([Membership(user_id=u["producer"].id, org_id=p.id, role="owner"), Membership(user_id=u["stylist"].id, org_id=p.id, role="stylist")])
'''


def wait(url, proc, secs=120):
    for _ in range(secs * 2):
        if proc.poll() is not None:
            sys.exit(f"{url} stopped early; see {tmp}/*.log")
        try:
            urllib.request.urlopen(url, timeout=20)
            return
        except Exception:
            time.sleep(.5)
    sys.exit(f"{url} did not start")


procs = []
code = 1
try:
    # a product photo for the brand's catalogue: a published product needs a real image
    sys.path.insert(0, str(R))
    from sceneseen.media import ffmpeg_exe
    subprocess.run([ffmpeg_exe(), "-v", "error", "-y", "-ss", "40", "-i", str(video), "-frames:v", "1", "-vf", "scale=640:-2", str(tmp / "product.jpg")], check=True)
    subprocess.run([sys.executable, "-c", seed], cwd=R, env=env, check=True)
    procs.append(subprocess.Popen([sys.executable, "-m", "backend", "serve", "--worker"], cwd=R, env=env, stdout=open(tmp / "api.log", "w"), stderr=subprocess.STDOUT))
    wait(API + "/ready", procs[0])
    if os.environ.get("E2E_VIEWER") == "1":
        env["CORS_ORIGINS"] = WEB + f",http://localhost:{VIEWER}"
        viewer = subprocess.Popen(["./node_modules/.bin/expo", "start", "--web", "--localhost", "--port", VIEWER],
                                  cwd=R / "mobile", env=env | {"EXPO_PUBLIC_PLATFORM": "1", "EXPO_PUBLIC_API_URL": API,
                                  "EXPO_PUBLIC_SUPABASE_URL": "", "EXPO_OFFLINE": "1", "CI": "1"},
                                  stdout=open(tmp / "expo.log", "w"), stderr=subprocess.STDOUT)
        procs.append(viewer)
        wait(f"http://localhost:{VIEWER}", viewer)
    mode = ["next", "start"] if os.environ.get("E2E_BUILD") else ["next", "dev"]
    if os.environ.get("E2E_BUILD"):
        subprocess.run(["pnpm", "exec", "next", "build"], cwd=R / "apps/web", env=env, check=True)
    procs.append(subprocess.Popen(["pnpm", "exec", *mode, "-H", "127.0.0.1", "-p", "3010"], cwd=R / "apps/web", env=env, stdout=open(tmp / "web.log", "w"), stderr=subprocess.STDOUT))
    wait(WEB + "/", procs[1])
    code = subprocess.run(["pnpm", "exec", "playwright", "test", *sys.argv[1:]], cwd=R / "apps/web",
                          env=env | {"E2E_PASSWORD": pw, "E2E_VIDEO": str(video), "E2E_TMP": str(tmp)}).returncode
finally:
    for p in procs:
        p.terminate()
    for p in procs:
        try:
            p.wait(15)
        except subprocess.TimeoutExpired:
            p.kill()
    if code:
        for f in ("api.log", "web.log"):
            t = (tmp / f).read_text(errors="replace") if (tmp / f).exists() else ""
            print(f"--- {f}\n" + "\n".join(x for x in t.splitlines() if "ERROR" in x or "Error" in x or " 500 " in x)[-2500:])
    subprocess.run(["pkill", "-f", f"postgres -D {tmp}"], check=False)
    if code and os.environ.get("E2E_KEEP"):
        print("kept", tmp)
    else:
        shutil.rmtree(tmp, ignore_errors=True)
sys.exit(code)
