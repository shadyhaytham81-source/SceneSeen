"""scripts/local_account.py (the owner's all-access account) must refuse anything but the isolated QA copy."""
import json, os, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def run(env_extra: dict) -> dict:
    env = {"PATH": os.environ["PATH"], "HOME": os.environ.get("HOME", ""), "PYTHONPATH": str(ROOT), "AUTH_PROVIDER": "local", "DATABASE_URL": "", "SUPABASE_URL": ""} | env_extra
    p = subprocess.run([sys.executable, "-B", "scripts/local_account.py"], cwd=ROOT, env=env, input=json.dumps({"email": "x@example.test", "password": "long-enough-pass"}),
                       capture_output=True, text=True, timeout=60)
    assert p.returncode == 1, p.stdout + p.stderr
    return json.loads(p.stdout.strip().splitlines()[-1])


def test_refuses_other_data_folders(tmp_path):
    assert run({"SCENESEEN_VAR": str(tmp_path / "ss-pilot")})["code"] == "refused"


def test_refuses_an_external_database(tmp_path):
    assert run({"SCENESEEN_VAR": str(tmp_path / "ss-pilot-qa"), "DATABASE_URL": "postgresql://elsewhere/db"})["code"] == "refused"


def test_refuses_live_auth(tmp_path):
    assert run({"SCENESEEN_VAR": str(tmp_path / "ss-pilot-qa"), "AUTH_PROVIDER": "supabase"})["code"] == "refused"
