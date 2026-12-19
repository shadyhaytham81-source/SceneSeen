#!/bin/zsh
# Local website review: FastAPI on 127.0.0.1:8320 + Next (production build) on 127.0.0.1:3320, on the isolated pilot data.
# Usage: scripts/website-preview.sh            (Ctrl-C stops both)
#        SCENESEEN_WORKER=1 scripts/website-preview.sh   (also run the AI worker, so uploads are analysed)
#        SCENESEEN_DEV=1 scripts/website-preview.sh   (next dev instead of next start, for editing)
# Loopback only. Never deploy: it enables the local workspace switcher and local admin mode.
set -u
w=${0:A:h:h}                                        # this worktree
p=$HOME/Projects/SceneSeen                          # parent checkout: Python environment + demo account reference
pilot=${SCENESEEN_VAR:-$HOME/Projects/ss-pilot}     # durable pilot: pg, files, orb, signing secret belong together
api=${API_PORT:-8320} web=${WEB_PORT:-3320}              # a second copy (e.g. QA on a copied pilot) can run beside the review
live=${SCENESEEN_LIVE_AUTH:-1}                        # 0 = local accounts only (no live Auth); for write tests on copied data
shared=$HOME/Projects/SceneSeen-shady/.env          # server-only shared config, read by path; never sourced, never shown

cd "$w" || exit 1
case "$(git branch --show-current)" in shady-website|codex/release-integration) ;; *) echo "unexpected website branch"; exit 1;; esac
[ ! -e .env ] || { echo "unexpected .env in the website root"; exit 1; }
for f in pg/PG_VERSION dev_jwt_secret demo_accounts.json; do [ -s "$pilot/$f" ] || { echo "pilot incomplete: $pilot/$f"; exit 1; }; done
for d in files orb; do [ -d "$pilot/$d" ] || { echo "pilot incomplete: $pilot/$d"; exit 1; }; done
[ -r "$shared" ] || { echo "shared config not readable (AI Intelligence and live signup need it)"; exit 1; }
for port in $api $web; do lsof -tiTCP:$port -sTCP:LISTEN >/dev/null && { echo "port $port is in use; stop that process first"; exit 1; }; done

apienv=(PATH="$PATH" HOME="$HOME" HF_HOME="$HOME/.cache/sceneseen-hf" HF_HUB_OFFLINE=1 SCENESEEN_DEVICE=cpu
  SCENESEEN_ENV=development SCENESEEN_VAR="$pilot" SCENESEEN_AI=on AI_INLINE_JOBS=0
  WEB_URL=http://127.0.0.1:$web API_URL=http://127.0.0.1:$api DATABASE_URL='' AUTH_PROVIDER=local STORAGE=local SUPABASE_URL=''
  SCENESEEN_SHARED_ENV="$shared" SCENESEEN_SHARED_LOCAL_ADMIN=1 SCENESEEN_WEB_AUTH=$([ "$live" = 1 ] && echo supabase))
env -i "${apienv[@]}" "$p/.venv/bin/python" -B -m uvicorn backend.main:app --host 127.0.0.1 --port $api --no-access-log &
api_pid=$!
worker_pid=
if [ "${SCENESEEN_WORKER:-0}" = 1 ]; then          # analyse uploads (detection, scenes, matching) on this machine's pilot data
  sleep 4                                          # the API starts the database first
  env -i "${apienv[@]}" "$p/.venv/bin/python" -B -m backend worker &
  worker_pid=$!
fi

# One-time "create my all-access account" form on /preview: only for the isolated QA copy with local accounts.
owner=(); case "$pilot" in */ss-pilot-qa*) [ "$live" = 0 ] && owner=(SCENESEEN_OWNER_SETUP=1 SCENESEEN_VAR="$pilot" SCENESEEN_PYTHON="$p/.venv/bin/python" SCENESEEN_REPO="$w");; esac

cd "$w/apps/web" || exit 1
mode=(start); [ "${SCENESEEN_DEV:-0}" = 1 ] && mode=(dev)
env -i PATH="$PATH" HOME="$HOME" NEXT_TELEMETRY_DISABLED=1 ${NEXT_DIST:+NEXT_DIST=$NEXT_DIST} \
  API_URL=http://127.0.0.1:$api NEXT_PUBLIC_API_URL=http://127.0.0.1:$api WEB_URL=http://127.0.0.1:$web NEXT_PUBLIC_WEB_URL=http://127.0.0.1:$web \
  SCENESEEN_REEL=1 SCENESEEN_PREVIEW_ACCOUNTS="$pilot/demo_accounts.json" "${owner[@]}" \
  ../../node_modules/.bin/next $mode --hostname 127.0.0.1 --port $web &
web_pid=$!

trap 'kill $api_pid $web_pid $worker_pid 2>/dev/null' INT TERM EXIT
echo "Website http://127.0.0.1:$web   Workspaces http://127.0.0.1:$web/preview   API http://127.0.0.1:$api/docs   pilot $pilot"
wait
