"""Everything, locally, with one command: API + AI worker, website, Studio, Brand, Admin, and the mobile app for a phone on the same Wi-Fi.

    python scripts/preview.py            this computer only
    python scripts/preview.py --phone    also reachable from phones on your Wi-Fi (trusted networks only)
    python scripts/preview.py --viewer   the same, with the official viewer app (mobile/) instead of the older apps/mobile

Stop with Ctrl+C. Needs `python -m backend demo` once. Nothing is deployed and nothing leaves your network."""
import json
import os
import signal
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

R = Path(__file__).resolve().parents[1]
viewer = "--viewer" in sys.argv
phone = viewer or "--phone" in sys.argv


def lan() -> str:
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("192.0.2.1", 9))             # no packet is sent; this only asks the system which address it would use
        return s.getsockname()[0]
    except OSError:
        sys.exit("No network: connect this computer to Wi-Fi first.")
    finally:
        s.close()


def port_free(p: int) -> None:
    with socket.socket() as s:
        if s.connect_ex(("127.0.0.1", p)) == 0:
            sys.exit(f"Port {p} is already in use. Stop the other preview first (lsof -nP -iTCP:{p} -sTCP:LISTEN).")


def wait(url: str, p: subprocess.Popen, name: str) -> None:
    for _ in range(240):
        if p.poll() is not None:
            sys.exit(f"{name} stopped early: see data/platform/preview-{name}.log")
        try:
            urllib.request.urlopen(url, timeout=10)
            return
        except Exception:
            time.sleep(.5)
    sys.exit(f"{name} did not start")


host = lan() if phone else "localhost"
for p in (8000, 3000) + ((8081,) if phone else ()):
    port_free(p)
var = Path(os.environ.get("SCENESEEN_VAR") or R / "data" / "platform")     # e.g. the QA copy, with its published shows and test accounts
if not (var / "demo_accounts.json").exists():
    sys.exit("Load the demonstration first: python -m backend demo")
api, web = f"http://{host}:8000", f"http://{host}:3000"
env = os.environ | {"HOST": "0.0.0.0" if phone else "127.0.0.1", "API_URL": api, "WEB_URL": web, "NEXT_PUBLIC_API_URL": api, "NEXT_PUBLIC_WEB_URL": web,
                    "EXPO_PUBLIC_API_URL": api, "EXPO_PUBLIC_WEB_URL": web, "HF_HUB_OFFLINE": "1", "PYTHONWARNINGS": "ignore"}
procs = []


def stop(*_):
    raise KeyboardInterrupt


for sig in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT):
    signal.signal(sig, stop)


specs: dict = {}            # name -> how to start it again
restarts: dict = {}


def start(name, cmd, cwd=R, show=False, extra=None):
    specs[name] = (cmd, cwd, show, extra)
    out = None if show else open(var / f"preview-{name}.log", "a")
    p = subprocess.Popen(cmd, cwd=cwd, env=env | (extra or {}), stdout=out, stderr=subprocess.STDOUT if out else None,
                         start_new_session=not show)        # Expo keeps the terminal: it draws the QR code and takes keys
    p.name = name
    procs.append(p)
    return p


try:
    # The API and the AI worker are separate processes. Scans run their models on the CPU inside the API (about 1 s warm):
    # a GPU driver failure aborts a process outright, and that must never take the API down while a phone is scanning.
    # Video analysis runs in the worker on the GPU; if it crashes, it is restarted and its job resumes from its lease.
    print("starting the API ...")
    wait("http://127.0.0.1:8000/ready", start("api", [sys.executable, "-m", "backend", "serve"], extra={"SCENESEEN_DEVICE": "cpu", "SCENESEEN_WARMUP": "1"}), "api")
    print("starting the AI worker ...")
    start("worker", [sys.executable, "-m", "backend", "worker"])
    print("starting the website ...")
    wait("http://127.0.0.1:3000/", start("web", ["pnpm", "exec", "next", "dev", "-p", "3000", "-H", env["HOST"]], R / "apps/web"), "web")
    # what a phone (or another computer) will see: the API and the site at the published address, and whether scanning can work
    problems = []
    for u in (f"{api}/health", f"{web}/sign-in"):
        try:
            urllib.request.urlopen(u, timeout=60)
        except Exception as e:
            problems.append(f"{u} is not reachable ({e})")
    try:
        rec = json.loads(urllib.request.urlopen(f"{api}/ready", timeout=60).read()).get("recognition", {})
        if not rec.get("index_available"):
            problems.append("no published video is indexed yet: scans will say 'not recognised' (Studio: upload, process, publish)")
        if rec.get("models_loadable") is False:
            problems.append("the AI models cannot be loaded (see data/platform/preview-api.log)")
        print(f"recognition index: {rec.get('reference_frames', '?')} frames, models loadable: {rec.get('models_loadable')}")
    except Exception as e:
        problems.append(f"{api}/ready failed ({e})")
    for x in problems:
        print("  ! " + x)
    print(f"""
  Website              {web}
  Scan a screen        {web}/scan      (live camera needs https or localhost; on a phone use the app or upload a photo)
  Partner player       {web}/partner-demo.html
  Studio (content)     {web}/studio
  Business (brands)    {web}/business
  Control (admins)     {web}/control
  API description      {api}/docs
  Accounts             {var / 'demo_accounts.json'}  ({', '.join(a.split('@')[0] for a in json.loads((var / 'demo_accounts.json').read_text()))})
""")
    if phone:
        print("  iPhone: open Expo Go and scan the QR code below (docs/IPHONE_PREVIEW.md)\n")
        # The viewer signs in with this preview's own test accounts, over this Wi-Fi: no hosted sign-in, and only in development.
        start("mobile", [str(R / "mobile/node_modules/.bin/expo") if viewer else "pnpm", *([] if viewer else ["exec", "expo"]), "start", "--lan", "--port", "8081", "--clear"],
              R / ("mobile" if viewer else "apps/mobile"), show=True,
              extra={"EXPO_PUBLIC_PLATFORM": "1", "EXPO_PUBLIC_ALLOW_LAN": "1", "EXPO_PUBLIC_SUPABASE_URL": ""} if viewer else None)
    # supervise: a part that stops is reported and started again (at most 5 times in 10 minutes); stopping Expo ends the preview
    while True:
        time.sleep(1)
        for p in list(procs):
            if p.poll() is None:
                continue
            procs.remove(p)
            name = getattr(p, "name", "?")
            cmd, cwd, show, extra = specs[name]
            if show:
                raise KeyboardInterrupt
            recent = [t for t in restarts.get(name, []) if time.time() - t < 600]
            print(f"  ! {name} stopped (exit {p.returncode}); see data/platform/preview-{name}.log", flush=True)
            if len(recent) >= 5:
                print(f"  ! {name} keeps stopping; not restarting it again", flush=True)
                continue
            restarts[name] = recent + [time.time()]
            q = start(name, cmd, cwd, show, extra)
            print(f"    restarted {name}", flush=True)
            if name == "api":
                try:
                    wait("http://127.0.0.1:8000/ready", q, "api")
                    print("    api is answering again", flush=True)
                except SystemExit as e:
                    print(f"  ! {e}", flush=True)
except KeyboardInterrupt:
    pass
finally:
    for p in procs:                             # whole process groups: pnpm starts the real servers as children
        try:
            os.killpg(p.pid, signal.SIGTERM) if os.getpgid(p.pid) == p.pid else p.terminate()
        except ProcessLookupError:
            pass
    for p in procs:
        try:
            p.wait(15)
        except subprocess.TimeoutExpired:
            p.kill()
