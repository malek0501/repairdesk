#!/usr/bin/env bash
# Scheduler: one backup every night at BACKUP_AT (Tunisia time by default), plus one shortly after start-up
# so a broken configuration is discovered immediately, not months later.
set -uo pipefail

export TZ="${TZ:-Africa/Tunis}"
AT="${BACKUP_AT:-02:30}"
log() { echo "[$(date -u +%FT%TZ)] scheduler: $*"; }

run() {
  local attempt
  for attempt in 1 2 3; do
    if backup.sh; then return 0; fi
    log "attempt $attempt failed; retrying in 15 minutes"
    sleep 900
  done
  log "giving up until the next scheduled run (see .last_failure)"
  return 1
}

until pg_isready -q; do log "waiting for the database"; sleep 3; done

latest="$(ls -1t /backups/repairdesk-*.tar.age 2>/dev/null | head -1 || true)"
if [[ -z "$latest" ]] || (( $(date +%s) - $(stat -c %Y "$latest") > 86400 )); then
  log "no backup from the last 24h: taking one now"
  sleep 20
  run
fi

while true; do
  now="$(date +%s)"
  next="$(date -d "today $AT" +%s)"
  if (( next <= now )); then next="$(date -d "tomorrow $AT" +%s)"; fi
  log "next backup at $(date -d "@$next" '+%F %T %Z')"
  sleep $(( next - now ))
  run
done
