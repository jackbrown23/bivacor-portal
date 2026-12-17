#!/usr/bin/env bash
# PostgreSQL binaries (initdb, pg_ctl, psql) must be on PATH. Only this
# temporary, Unix-socket-only cluster is used. Never uses the app database.
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d /tmp/room-db.XXXXXXXX)
trap 'pg_ctl -D "$work/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf -- "$work"' EXIT
initdb -D "$work/data" -U postgres --no-locale -E UTF8 -A trust >/dev/null
pg_ctl -D "$work/data" -l "$work/log" -o "-c listen_addresses='' -k $work" -w start >/dev/null
psql -X -q -v ON_ERROR_STOP=1 -h "$work" -U postgres -d postgres -f test.sql
