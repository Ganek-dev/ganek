# Sourced by scripts/backup.sh and scripts/restore.sh. Both run pg_dump /
# pg_restore inside the bundled `postgres` service, so they must stop when
# GANEK_DATABASE_URL (from .env or the environment) sends the app to another
# database: a backup would dump the empty bundled database and report
# success, a restore would write where the app never reads.
#
#   require_bundled_db backup|restore [dump]
#
# Reads the URL the backend actually gets from `$COMPOSE config`, so .env,
# the shell environment and COMPOSE_CMD overrides all count. The message
# names host, port, database and user, never the password.

_GANEK_DB_TARGET_PY='
import json, sys
from urllib.parse import urlsplit

env = json.load(sys.stdin).get("services", {}).get("backend", {}).get("environment") or {}
if isinstance(env, list):
    env = dict(item.split("=", 1) for item in env if "=" in item)
url = env.get("GANEK_DATABASE_URL") or ""
u = urlsplit(url)
name = u.path.strip("/")
if not url or (u.hostname == "postgres" and name == "ganek"):
    print("bundled")
else:
    print(u.hostname or "HOST", u.port or 5432, name or "DATABASE", u.username or "USER")
'

require_bundled_db() {
  local mode="$1" dump="${2:-DUMP}" target host port name user
  target="$($COMPOSE config --format json | python3 -c "$_GANEK_DB_TARGET_PY")"
  [ "$target" = "bundled" ] && return 0
  read -r host port name user <<<"$target"
  local conn="-h $host -p $port -U $user"
  {
    if [ "$mode" = "backup" ]; then
      echo "backup.sh: stopped before dumping anything."
    else
      echo "restore.sh: stopped before changing anything."
    fi
    echo "GANEK_DATABASE_URL points at your own database ($name on $host:$port),"
    echo "not the bundled Postgres. This script only works on the bundled one."
    echo
    if [ "$mode" = "backup" ]; then
      echo "Dump your database with pg_dump instead, for example:"
      echo
      echo "  pg_dump $conn -Fc -f ganek-db-\$(date -u +%Y%m%dT%H%M%SZ).dump $name"
      echo
      echo "Back up the CV bucket too (your S3 provider's tooling, or the"
      echo "bundled MinIO volume)."
    else
      echo "Restore yours by hand, keeping erased candidates erased:"
      echo
      echo "  pg_dump $conn --data-only --inserts --on-conflict-do-nothing -t erasure_tombstones -f tombstones.sql $name"
      echo "  docker compose stop backend worker frontend"
      echo "  pg_restore $conn -d $name --clean --if-exists --no-owner --exit-on-error $dump"
      echo "  docker compose up -d"
      echo "  psql $conn -d $name -v ON_ERROR_STOP=1 -f tombstones.sql"
      echo "  docker compose exec -T backend uv run python -m app.services.tombstones"
    fi
    echo
    echo "Details: https://ganek.dev/self-hosting/#backups-and-restore"
  } >&2
  exit 3
}
