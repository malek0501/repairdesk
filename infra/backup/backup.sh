#!/usr/bin/env bash
# One complete backup: database + uploaded photos -> ONE encrypted archive, optionally copied off-site.
#   /backups/repairdesk-YYYYMMDDTHHMMSSZ.tar.age
# Never stores anything unencrypted: backups contain customers' personal data.
set -Eeuo pipefail

DIR="${BACKUP_DIR:-/backups}"
STORAGE="${STORAGE_DIR:-/data/storage}"
KEEP_RECENT="${BACKUP_KEEP_RECENT:-14}"           # newest N backups are always kept
REMOTE="${BACKUP_RCLONE_REMOTE:-}"                # e.g. offsite:repairdesk-backups  (config via RCLONE_CONFIG_* env)
REMOTE_RETENTION_DAYS="${BACKUP_REMOTE_RETENTION_DAYS:-90}"
log() { echo "[$(date -u +%FT%TZ)] backup: $*"; }

heartbeat() { # optional dead-man's switch (Healthchecks.io style): alerts you when backups STOP arriving
  [[ -n "${BACKUP_HEARTBEAT_URL:-}" ]] && curl -fsS -m 10 -o /dev/null "${BACKUP_HEARTBEAT_URL}${1:-}" || true
}
on_error() {
  local line="$1"
  log "FAILED at line $line"
  echo "$(date -u +%FT%TZ) failed at line $line" > "$DIR/.last_failure" 2>/dev/null || true
  heartbeat /fail
}
trap 'on_error $LINENO' ERR

if [[ -z "${BACKUP_AGE_RECIPIENT:-}" ]]; then
  log "REFUSING to run: BACKUP_AGE_RECIPIENT is not set (backups are never stored unencrypted)."
  exit 2
fi
recipients=()
for r in $BACKUP_AGE_RECIPIENT; do recipients+=(-r "$r"); done

mkdir -p "$DIR/.work"
work="$(mktemp -d -p "$DIR/.work")"
trap 'rm -rf "$work"' EXIT
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
out="$DIR/repairdesk-$stamp.tar.age"
started="$(date +%s)"
heartbeat /start

# 1) database: custom format keeps grants and RLS policies; --no-owner so it restores on any server
log "dumping database"
pg_dump -Fc --no-owner "$PGDATABASE" > "$work/db.dump"
pg_restore --list "$work/db.dump" > /dev/null          # the dump must be readable

# 2) uploaded photos
log "archiving photos"
if [[ -d "$STORAGE" ]]; then tar -C "$STORAGE" -cf "$work/storage.tar" .; else tar -cf "$work/storage.tar" -T /dev/null; fi
tar -tf "$work/storage.tar" > /dev/null
storage_files="$(tar -tf "$work/storage.tar" | grep -c '\.jpg$' || true)"

# 3) manifest: what a correct restore must reproduce (checked by restore-test.sh)
IFS='|' read -r shops customers tickets photos migrations rls_tables < <(psql -tA -F'|' -c "
  select (select count(*) from shops), (select count(*) from customers), (select count(*) from tickets),
         (select count(*) from ticket_photos where status = 'uploaded'), (select count(*) from schema_migrations),
         (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity)")
printf '{"created_at":"%s","shops":%s,"customers":%s,"tickets":%s,"photos":%s,"storage_files":%s,"migrations":%s,"rls_tables":%s}\n' \
  "$stamp" "$shops" "$customers" "$tickets" "$photos" "$storage_files" "$migrations" "$rls_tables" > "$work/manifest.json"
(cd "$work" && sha256sum db.dump storage.tar manifest.json > SHA256SUMS)

# 4) one encrypted archive (written under a temp name, renamed only when complete)
log "encrypting"
tar -C "$work" -cf - db.dump storage.tar manifest.json SHA256SUMS | age "${recipients[@]}" -o "$out.partial"
[[ "$(head -c 21 "$out.partial")" == "age-encryption.org/v1" ]] || { log "output is not an age file"; exit 1; }
mv "$out.partial" "$out"
sha256sum "$out" | sed "s#$DIR/##" > "$out.sha256"
size="$(stat -c %s "$out")"
log "wrote $(basename "$out") ($size bytes; $shops shops, $tickets tickets, $storage_files photos)"

# 5) off-site copy (a backup on the same server is not a backup)
if [[ -n "$REMOTE" ]]; then
  log "copying off-site to $REMOTE"
  rclone copyto "$out" "$REMOTE/$(basename "$out")" --retries 3 --low-level-retries 5
  rclone check "$DIR" "$REMOTE" --one-way --size-only --include "$(basename "$out")" > /dev/null
  rclone delete "$REMOTE" --min-age "${REMOTE_RETENTION_DAYS}d" --include "repairdesk-*.tar.age" || true
  log "off-site copy verified"
else
  log "WARNING: BACKUP_RCLONE_REMOTE not set, so there is NO off-site copy"
fi

# 6) local retention: newest N, plus one per week (Sundays, 8 weeks), plus the 1st of each month (6 months)
now="$(date -u +%s)"
i=0
for f in $(ls -1 "$DIR"/repairdesk-*.tar.age 2>/dev/null | sort -r); do
  i=$((i + 1))
  d="$(basename "$f")"; d="${d#repairdesk-}"; d="${d:0:8}"
  age_days=$(( (now - $(date -u -d "$d" +%s)) / 86400 ))
  keep=0
  if (( i <= KEEP_RECENT )); then keep=1; fi
  if [[ "$(date -u -d "$d" +%u)" == "7" ]] && (( age_days <= 56 )); then keep=1; fi
  if [[ "${d:6:2}" == "01" ]] && (( age_days <= 190 )); then keep=1; fi
  if (( keep == 0 )); then rm -f "$f" "$f.sha256"; log "pruned $(basename "$f")"; fi
done

date -u +%FT%TZ > "$DIR/.last_success"
rm -f "$DIR/.last_failure"
heartbeat ""
log "done in $(( $(date +%s) - started ))s"
