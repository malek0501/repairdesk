#!/usr/bin/env bash
# Copies the server's ENCRYPTED backups to this computer (run it from your PC, e.g. Git Bash on Windows).
# This is the off-site copy: if the server or the cloud account disappears, the backups survive here.
# The files are encrypted with your age key, so keeping them in OneDrive/Google Drive is fine.
#   bash infra/deploy/pull-backups.sh azureuser@<server-ip> "$HOME/OneDrive/RepairDesk-backups"
# Schedule it (Windows Task Scheduler / cron) to run every day after the nightly backup (02:30 server time).
set -euo pipefail
SERVER="${1:?user@server}"
DEST="${2:?local folder}"
VOLUME="${VOLUME:-repairdesk_backups}"
mkdir -p "$DEST"

# Only the encrypted archives and their checksums leave the server; nothing readable without your private key.
ssh "$SERVER" "docker run --rm -v $VOLUME:/b:ro alpine:3 sh -c 'cd /b && tar -cf - repairdesk-*.tar.age repairdesk-*.sha256 2>/dev/null'" \
  | tar -xf - -C "$DEST"

newest=$(ls -1t "$DEST"/repairdesk-*.tar.age 2>/dev/null | head -1 || true)
[[ -n "$newest" ]] || { echo "No backup copied. Check the server." >&2; exit 1; }
echo "Backups in $DEST ($(ls -1 "$DEST"/repairdesk-*.tar.age | wc -l) files). Newest: $(basename "$newest")"
# Keep the last 60 locally
ls -1t "$DEST"/repairdesk-*.tar.age | tail -n +61 | while read -r f; do rm -f "$f" "$f.sha256"; done
