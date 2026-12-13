# Sourced by scripts/backup.sh and scripts/restore.sh. Both run pg_dump /
# pg_restore inside the bundled `postgres` service, so they must stop when
# GANEK_DATABASE_URL (from .env or the environment) sends the app to another
# database: a backup would dump the empty bundled database and report
# success, a restore would write where the app never reads.
#
#   require_bundled_db backup|restore [dump] [cvs.tgz]
#
# backup.sh calls it in a subshell: exit 3 there means "skip the dump",
# and the CV bucket volume is still backed up.
#
# Reads the URL the backend actually gets from `$COMPOSE config`, so .env,
# the shell environment and COMPOSE_CMD overrides all count. The message
# names host, port, database and user, never the password.

_GANEK_DB_TARGET_PY='
import json, sys
from urllib.parse import urlsplit

config = json.load(sys.stdin)
env = config.get("services", {}).get("backend", {}).get("environment") or {}
if isinstance(env, list):
    env = dict(item.split("=", 1) for item in env if "=" in item)
url = env.get("GANEK_DATABASE_URL") or ""
u = urlsplit(url)
name = u.path.strip("/")
volume = (config.get("volumes", {}).get("miniodata") or {}).get("name") or "VOLUME"
if not url or (u.hostname == "postgres" and name == "ganek"):
    print("bundled")
else:
    print(u.hostname or "HOST", u.port or 5432, name or "DATABASE", u.username or "USER", volume)
'

require_bundled_db() {
  local mode="$1" dump="${2:-DUMP}" cvs="${3:-}" target host port name user volume
  # explicit: backup.sh runs this left of `||`, where set -e does not apply
  target="$($COMPOSE config --format json | python3 -c "$_GANEK_DB_TARGET_PY")" || exit 1
  [ "$target" = "bundled" ] && return 0
  read -r host port name user volume <<<"$target"
  local conn="-h $host -p $port -U $user"
  if [ -n "$cvs" ]; then
    cvs="$(cd "$(dirname "$cvs")" && pwd)/$(basename "$cvs")"
  else
    cvs="\$PWD/ganek-cvs-<ts>.tgz"
  fi
  {
    if [ "$mode" = "backup" ]; then
      echo "backup.sh: skipped the database dump; the CV bucket is still backed up."
    else
      echo "restore.sh: stopped before changing anything."
    fi
    echo "GANEK_DATABASE_URL points at your own database ($name on $host:$port),"
    echo "not the bundled Postgres. The database part of this script only works"
    echo "on the bundled one."
    echo
    if [ "$mode" = "backup" ]; then
      echo "Dump your database with pg_dump instead, for example:"
      echo
      echo "  pg_dump $conn -Fc -f ganek-db-\$(date -u +%Y%m%dT%H%M%SZ).dump $name"
      echo
      echo "With your own S3 storage instead of the bundled MinIO, back the"
      echo "bucket up with your provider's tooling."
    else
      echo "Restore yours by hand, keeping erased candidates erased:"
      echo
      echo "  pg_dump $conn --data-only --inserts --on-conflict-do-nothing -t erasure_tombstones -f tombstones.sql $name"
      echo "  docker compose stop backend worker frontend"
      echo "  pg_restore $conn -d $name --clean --if-exists --no-owner --exit-on-error $dump"
      echo "  docker compose stop minio"
      echo "  docker run --rm -v $volume:/data -v \"$cvs:/backup.tgz:ro\" alpine sh -c 'find /data -mindepth 1 -delete && tar xzf /backup.tgz -C /data'"
      echo "  docker compose up -d"
      echo "  psql $conn -d $name -v ON_ERROR_STOP=1 -f tombstones.sql"
      echo "  docker compose exec -T backend uv run python -m app.services.tombstones"
    fi
    echo
    echo "Details: https://ganek.dev/self-hosting/#backups-and-restore"
  } >&2
  exit 3
}
