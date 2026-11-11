#!/usr/bin/env bash
# RESTORE DRILL. Proves a backup is actually restorable WITHOUT touching production data:
# decrypts the archive, restores it into a throw-away database, and compares what came back with the
# manifest written at backup time. Run it regularly (monthly) and after any change to the backup setup.
#
#   restore-test.sh /backups/repairdesk-XXXX.tar.age /keys/identity.txt
#
# The identity file is the PRIVATE key. Keep it OFF the server (password manager / offline USB).
set -Eeuo pipefail

archive="${1:-}"; identity="${2:-}"
[[ -f "$archive" && -f "$identity" ]] || { echo "usage: restore-test.sh <archive.tar.age> <identity-file>"; exit 2; }

log() { echo "[$(date -u +%FT%TZ)] restore-test: $*"; }
work="$(mktemp -d -p "${BACKUP_DIR:-/backups}/.work" 2>/dev/null || mktemp -d)"
db="restore_drill_$(date +%s)"
cleanup() { psql -d postgres -qc "DROP DATABASE IF EXISTS \"$db\" WITH (FORCE)" > /dev/null 2>&1 || true; rm -rf "$work"; }
trap cleanup EXIT

log "decrypting $(basename "$archive")"
age -d -i "$identity" "$archive" | tar -x -C "$work"
(cd "$work" && sha256sum -c SHA256SUMS > /dev/null) && log "checksums OK"

# The restored data references the application role (grants); make sure it exists like on the real server.
psql -d postgres -v ON_ERROR_STOP=1 -v pw="${APP_DB_PASSWORD:-drill}" -qt <<'SQL' > /dev/null
SELECT format('CREATE ROLE repairdesk_app LOGIN PASSWORD %L NOSUPERUSER NOBYPASSRLS', :'pw')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'repairdesk_app') \gexec
SQL

log "restoring into temporary database $db"
psql -d postgres -qc "CREATE DATABASE \"$db\""
pg_restore --no-owner -d "$db" "$work/db.dump"

q() { psql -d "$db" -tA -c "$1"; }
j() { sed -n "s/.*\"$1\":\([0-9]*\).*/\1/p" "$work/manifest.json"; }
fail=0
check() { # name expected actual
  if [[ "$2" == "$3" ]]; then log "OK    $1 = $3"; else log "FAIL  $1: manifest says $2, restored $3"; fail=1; fi
}
check shops          "$(j shops)"          "$(q 'select count(*) from shops')"
check customers      "$(j customers)"      "$(q 'select count(*) from customers')"
check tickets        "$(j tickets)"        "$(q 'select count(*) from tickets')"
check photos         "$(j photos)"         "$(q "select count(*) from ticket_photos where status = 'uploaded'")"
check migrations     "$(j migrations)"     "$(q 'select count(*) from schema_migrations')"
check storage_files  "$(j storage_files)"  "$(tar -tf "$work/storage.tar" | grep -c '\.jpg$' || true)"

# Security properties must survive a restore: row level security switched on for the same tables as in production,
# and every one of those tables still has its policies (whatever their name: tenant_isolation, tenant_read...).
# A table with RLS on but no policy would look empty to the app, so that is a failure too.
restored_rls="$(q "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relrowsecurity")"
if [[ -n "$(j rls_tables)" ]]; then
  check rls_tables "$(j rls_tables)" "$restored_rls"
else
  log "SKIP  rls_tables: backup made before this check existed (restored $restored_rls)"
fi
check rls_tables_without_policy 0 "$(q "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r' and c.relrowsecurity
    and not exists (select 1 from pg_policies p where p.schemaname='public' and p.tablename=c.relname)")"

if (( fail )); then log "RESTORE DRILL FAILED"; exit 1; fi
log "RESTORE DRILL PASSED: the backup is restorable and complete"
