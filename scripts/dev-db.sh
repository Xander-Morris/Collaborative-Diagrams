#!/usr/bin/env bash
# Runs a private Postgres for this project on port 5544, without Docker.
# Data lives in .local/pg and any Postgres you already run is untouched.
# Usage: scripts/dev-db.sh [start|stop|status]
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v initdb >/dev/null; then
  for dir in "/c/Program Files/PostgreSQL"/*/bin; do
    [ -x "$dir/initdb.exe" ] && PATH="$dir:$PATH"
  done
fi
command -v initdb >/dev/null || { echo "Postgres is not installed (initdb not found)" >&2; exit 1; }

data=.local/pg
case "${1:-start}" in
  start)
    if [ ! -d "$data" ]; then
      mkdir -p .local
      initdb -D "$data" -U diagrams --auth=trust --encoding=UTF8 --locale=C >/dev/null
    fi
    pg_ctl -D "$data" status >/dev/null ||
      pg_ctl -D "$data" -w -l .local/pg.log -o "-p 5544 -c listen_addresses=localhost" start >/dev/null
    for db in diagrams diagrams_test; do
      psql -h localhost -p 5544 -U diagrams -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$db'" |
        grep -q 1 || createdb -h localhost -p 5544 -U diagrams "$db"
    done
    echo "Postgres is running on localhost:5544 (databases: diagrams, diagrams_test)"
    ;;
  stop) pg_ctl -D "$data" -w stop ;;
  status) pg_ctl -D "$data" status ;;
  *) echo "Usage: $0 [start|stop|status]" >&2; exit 1 ;;
esac
