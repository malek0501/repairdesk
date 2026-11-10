#!/usr/bin/env bash
# DISASTER RECOVERY: replaces the live database and photos with the contents of a backup.
#
#   docker compose stop caddy web api
#   docker compose --profile tools run --rm -v /secure/identity.txt:/keys/identity.txt:ro restore \
#       /backups/repairdesk-XXXX.tar.age /keys/identity.txt --i-understand-this-replaces-all-data
#   docker compose up -d
#
# Run restore-test.sh first on the same archive if you have any doubt.
set -Eeuo pipefail

archive="${1:-}"; identity="${2:-}"; confirm="${3:-}"
[[ -f "$archive" && -f "$identity" ]] || { echo "usage: restore.sh <archive.tar.age> <identity-file> --i-understand-this-replaces-all-data"; exit 2; }
[[ "$confirm" == "--i-understand-this-replaces-all-data" ]] || { echo "refusing: this REPLACES all current data. Add --i-understand-this-replaces-all-data"; exit 2; }

log() { echo "[$(date -u +%FT%TZ)] restore: $*"; }
STORAGE="${STORAGE_DIR:-/data/storage}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

log "decrypting and verifying"
age -d -i "$identity" "$archive" | tar -x -C "$work"
(cd "$work" && sha256sum -c SHA256SUMS > /dev/null)

psql -d postgres -v ON_ERROR_STOP=1 -v pw="${APP_DB_PASSWORD:?APP_DB_PASSWORD must be set}" -qt <<'SQL' > /dev/null
SELECT format('CREATE ROLE repairdesk_app LOGIN PASSWORD %L NOSUPERUSER NOBYPASSRLS', :'pw')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'repairdesk_app') \gexec
SQL

log "replacing database $PGDATABASE"
psql -d postgres -qc "DROP DATABASE IF EXISTS \"$PGDATABASE\" WITH (FORCE)"
psql -d postgres -qc "CREATE DATABASE \"$PGDATABASE\""
pg_restore --no-owner -d "$PGDATABASE" "$work/db.dump"

log "replacing photos in $STORAGE"
find "$STORAGE" -mindepth 1 -delete
tar -x -C "$STORAGE" -f "$work/storage.tar" --no-same-owner
# the API container runs as uid 1000 ("node") and must own what it reads and writes
chown -R 1000:1000 "$STORAGE" 2>/dev/null || log "WARNING: could not chown photos (run this service as root)"

log "restored: $(cat "$work/manifest.json")"
log "DONE. Start the stack again: docker compose up -d"
