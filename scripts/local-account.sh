#!/bin/zsh
# Your personal all-access account on the LOCAL QA copy only (never the shared Supabase project).
# Usage: scripts/local-account.sh            (asks for e-mail, name and password; the password is never echoed or stored in clear)
# Makes the account an administrator and the owner of two local test organisations, so Brand and Production open
# as a real member (not as admin), while every other organisation stays reachable through the admin role.
set -u
w=${0:A:h:h}
p=$HOME/Projects/SceneSeen
pilot=${SCENESEEN_VAR:-$HOME/Projects/ss-pilot-qa}
case "$pilot" in */ss-pilot-qa*) ;; *) echo "refusing: only the QA copy ($HOME/Projects/ss-pilot-qa) is allowed, not $pilot"; exit 1;; esac
[ -s "$pilot/pg/PG_VERSION" ] || { echo "no QA database at $pilot"; exit 1; }
cd "$w" || exit 1

env -i PATH="$PATH" HOME="$HOME" SCENESEEN_ENV=development SCENESEEN_VAR="$pilot" DATABASE_URL='' AUTH_PROVIDER=local STORAGE=local SUPABASE_URL='' \
  PYTHONPATH="$w" "$p/.venv/bin/python" -B scripts/local_account.py
