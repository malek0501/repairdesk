#!/usr/bin/env bash
# Installs or updates RepairDesk on a prepared server, FROM YOUR PC (Git Bash). Safe to run again for every update.
#   bash infra/deploy/deploy.sh <server ip> <site address>
# Example (after `terraform apply`):
#   bash infra/deploy/deploy.sh 20.19.1.2 repairdesk-pilote.francecentral.cloudapp.azure.com
#
# Reads, never prints:
#   ~/.ssh/repairdesk                 SSH key of the server
#   ~/.repairdesk/backup-key.txt      only its PUBLIC key line is sent (the private key never leaves this computer)
#   ~/.repairdesk/ghcr-token.txt      GitHub token with read:packages, to download the app images
# Optional: CONTACT="+216 ..." GH_OWNER=malek0501 SMALL=1 (small VM overlay, default) APP_USER=azureuser
set -euo pipefail

IP="${1:?server ip}"
SITE="${2:?site address, e.g. app.mydomain.tn}"
APP_USER="${APP_USER:-azureuser}"
GH_OWNER="${GH_OWNER:-malek0501}"
CONTACT="${CONTACT:-+216 56 563 302 / malekher4@gmail.com}"
KEY="${SSH_KEY:-$HOME/.ssh/repairdesk}"
SECRETS="$HOME/.repairdesk"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ssh_() { ssh -i "$KEY" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 "$APP_USER@$IP" "$@"; }
scp_() { scp -i "$KEY" -o StrictHostKeyChecking=accept-new -q "$@"; }
say() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }

[[ -f "$KEY" ]] || { echo "Missing SSH key $KEY" >&2; exit 1; }
[[ -f "$SECRETS/ghcr-token.txt" ]] || { echo "Missing $SECRETS/ghcr-token.txt (GitHub token with read:packages)" >&2; exit 1; }
AGE_PUB="$(grep -o 'age1[0-9a-z]*' "$SECRETS/backup-key.txt" | head -1)"
[[ -n "$AGE_PUB" ]] || { echo "No public key found in $SECRETS/backup-key.txt" >&2; exit 1; }

say "Waiting for the server's first-boot preparation (Docker, swap, firewall)"
for i in $(seq 1 60); do
  if ssh_ 'test -f /var/lib/repairdesk-setup.done' 2>/dev/null; then break; fi
  [[ $i == 60 ]] && { echo "Still not ready after 10 minutes. Look at /var/log/repairdesk-setup.log on the server." >&2; exit 1; }
  sleep 10
done
ssh_ 'docker version --format "Docker {{.Server.Version}}"; free -h | sed -n 1,3p'

say "Copying the app files"
ssh_ 'mkdir -p /opt/repairdesk/infra/caddy'
scp_ "$ROOT/docker-compose.yml" "$ROOT/docker-compose.small.yml" "$ROOT/infra/deploy/update.sh" "$ROOT/infra/deploy/new-env.sh" "$ROOT/infra/deploy/grow-disk.sh" "$ROOT/infra/deploy/watchdog.sh" "$APP_USER@$IP:/opt/repairdesk/"
scp_ "$ROOT/infra/caddy/Caddyfile" "$APP_USER@$IP:/opt/repairdesk/infra/caddy/"

say "Configuration (.env): created once with fresh secrets, then never changed"
if ssh_ 'test -f /opt/repairdesk/.env'; then
  echo "   .env already there: kept as is"
else
  ssh_ "bash /opt/repairdesk/new-env.sh '$SITE' '$AGE_PUB' '$CONTACT' '$GH_OWNER'"
fi

say "Access to the app images"
tr -d '\r\n' < "$SECRETS/ghcr-token.txt" | ssh_ "docker login ghcr.io -u '$GH_OWNER' --password-stdin" >/dev/null && echo "   logged in to ghcr.io"

say "Starting / updating"
ssh_ "SMALL=${SMALL:-1} bash /opt/repairdesk/update.sh"

say "Watchdog (disk, memory, services, certificate: emails ALERT_EMAIL from .env)"
ssh_ 'sudo bash /opt/repairdesk/watchdog.sh --install'

say "Checking the public address"
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "https://$SITE/fr" || true)
  [[ "$code" == 200 ]] && { echo "   https://$SITE answers (HTTPS OK)"; break; }
  [[ $i == 30 ]] && echo "   https://$SITE does not answer yet (last status: $code). The certificate can take a minute."
  sleep 5
done
