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

# Optional separate DATA disk (recommended): all Docker data (database, photos, backups) lives on it, so the machine
# can be resized or even rebuilt without touching the data. DATA_DEVICE=/dev/... ; on Azure the first data disk is
# /dev/disk/azure/scsi1/lun0. DATA_WAIT=seconds to wait for it (it can be attached a moment after first boot).
DATA_DEVICE="${DATA_DEVICE:-}"
DATA_DIR="${DATA_DIR:-/data}"
if [[ -n "$DATA_DEVICE" ]]; then
  say "Data disk ${DATA_DEVICE} -> ${DATA_DIR}"
  for _ in $(seq 1 "${DATA_WAIT:-0}"); do [[ -e "$DATA_DEVICE" ]] && break; sleep 1; done
  [[ -e "$DATA_DEVICE" ]] || { echo "Data disk $DATA_DEVICE not found" >&2; exit 1; }
  dev="$(readlink -f "$DATA_DEVICE")"
  # Format ONLY a blank disk: a disk that already holds data (reattached to a new machine) is never wiped.
  if ! blkid "$dev" >/dev/null 2>&1; then
    mkfs.ext4 -q -L repairdesk-data "$dev"
  fi
  uuid="$(blkid -s UUID -o value "$dev")"
  mkdir -p "$DATA_DIR"
  grep -q "$uuid" /etc/fstab || echo "UUID=$uuid $DATA_DIR ext4 defaults,nofail,discard 0 2" >> /etc/fstab
  mountpoint -q "$DATA_DIR" || mount "$DATA_DIR"
  mkdir -p "$DATA_DIR/docker"
  # Docker keeps everything (images, volumes) on the data disk
  mkdir -p /etc/docker
  printf '{\n  "data-root": "%s/docker"\n}\n' "$DATA_DIR" > /etc/docker/daemon.json
fi

say "System updates"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get upgrade -yq
apt-get install -yq ca-certificates curl ufw unattended-upgrades docker.io docker-compose-v2
# Docker must not start before the data disk is mounted (after a reboot)
if [[ -n "$DATA_DEVICE" ]]; then
  mkdir -p /etc/systemd/system/docker.service.d
  printf '[Unit]\nRequiresMountsFor=%s\n' "$DATA_DIR" > /etc/systemd/system/docker.service.d/data-disk.conf
  systemctl daemon-reload
  systemctl restart docker
fi
systemctl enable --now docker
docker info --format '   Docker data: {{.DockerRootDir}}'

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
