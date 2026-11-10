#!/usr/bin/env bash
# Healthy only if the last SUCCESSFUL backup is recent. Docker shows "unhealthy" otherwise.
set -euo pipefail
max_hours="${BACKUP_MAX_AGE_HOURS:-36}"
f=/backups/.last_success
[[ -f "$f" ]] || exit 1
age=$(( $(date +%s) - $(stat -c %Y "$f") ))
(( age < max_hours * 3600 ))
