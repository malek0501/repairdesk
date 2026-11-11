#!/usr/bin/env bash
# One-time preparation of a fresh Ubuntu 24.04 server (Azure VM, Tunisian VPS...). Run it ON THE SERVER:
#   sudo bash server-setup.sh
# It installs Docker, adds swap (vital on 1-2 GB machines), turns on automatic security updates, opens only
# SSH/HTTP/HTTPS in the firewall, and prepares /opt/repairdesk. Safe to run twice.
set -euo pipefail

if [[ $EUID -ne 0 ]]; then echo "Run with sudo: sudo bash $0" >&2; exit 1; fi
USER_NAME="${SUDO_USER:-$(logname 2>/dev/null || echo root)}"
SWAP_GB="${SWAP_GB:-2}"
say() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }

say "System updates"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get upgrade -yq
apt-get install -yq ca-certificates curl ufw unattended-upgrades docker.io docker-compose-v2
systemctl enable --now docker

say "Automatic security updates"
dpkg-reconfigure -f noninteractive unattended-upgrades

say "Swap (${SWAP_GB} GB): lets a 1 GB machine survive memory peaks instead of killing the database"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l "${SWAP_GB}G" /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
sysctl -w vm.swappiness=10 >/dev/null
echo 'vm.swappiness=10' > /etc/sysctl.d/99-repairdesk.conf

say "Firewall: only SSH, HTTP and HTTPS"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
ufw status | sed 's/^/   /'

say "Docker without sudo for ${USER_NAME}, and the app folder"
usermod -aG docker "$USER_NAME"
mkdir -p /opt/repairdesk/infra/caddy
chown -R "$USER_NAME":"$USER_NAME" /opt/repairdesk

say "Done"
echo "   Log out and back in (so '${USER_NAME}' can use docker), then copy the app files to /opt/repairdesk."
free -h | sed 's/^/   /'
