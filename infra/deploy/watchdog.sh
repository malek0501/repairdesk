#!/usr/bin/env bash
# Server watchdog: every 5 minutes (systemd timer), checks the things that break a small server and emails the
# operator through the app's own SMTP settings (.env) when a problem APPEARS, again every 6 hours while it lasts,
# and once when it is RESOLVED. Optionally pings a dead-man's-switch URL (healthchecks.io) after every run, so you
# are also warned when the whole server is down and this script cannot run at all.
#
#   sudo bash watchdog.sh --install     install/refresh the systemd timer (deploy.sh does it for you)
#   bash watchdog.sh --test             send a test email now
#   bash watchdog.sh                    one check (what the timer runs)
#
# Settings read from /opt/repairdesk/.env:
#   ALERT_EMAIL=you@example.com          who receives the alerts (required for emails)
#   WATCHDOG_HEARTBEAT_URL=https://hc-ping.com/...   optional, pinged after every check (with /fail when a problem is open)
#   SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / MAIL_FROM   the app's mail settings (MAIL_DRIVER=smtp)
#   ALERT_DISK_PCT=80  ALERT_MEM_MB=100  ALERT_SWAP_PCT=60  ALERT_CERT_DAYS=14   thresholds (optional)
set -uo pipefail

APP_DIR="${APP_DIR:-/opt/repairdesk}"
STATE_DIR="${STATE_DIR:-/var/lib/repairdesk-watchdog}"
SELF="$(readlink -f "$0")"

if [[ "${1:-}" == "--install" ]]; then
  [[ $EUID -eq 0 ]] || { echo "Run with sudo" >&2; exit 1; }
  install -m 0755 "$SELF" /usr/local/bin/repairdesk-watchdog
  cat > /etc/systemd/system/repairdesk-watchdog.service <<UNIT
[Unit]
Description=RepairDesk watchdog (disk, memory, containers, certificate)
After=docker.service

[Service]
Type=oneshot
Environment=APP_DIR=$APP_DIR
ExecStart=/usr/local/bin/repairdesk-watchdog
UNIT
  cat > /etc/systemd/system/repairdesk-watchdog.timer <<'UNIT'
[Unit]
Description=Run the RepairDesk watchdog every 5 minutes

[Timer]
OnBootSec=3min
OnUnitActiveSec=5min
Persistent=true

[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl enable --now repairdesk-watchdog.timer >/dev/null
  echo "Watchdog installed: $(systemctl is-active repairdesk-watchdog.timer) (every 5 minutes)"
  exit 0
fi

# ---- settings from the app's .env (simple KEY=value lines; values may contain spaces)
env_get() { grep -m1 "^$1=" "$APP_DIR/.env" 2>/dev/null | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }
ALERT_EMAIL="$(env_get ALERT_EMAIL)"
HEARTBEAT="$(env_get WATCHDOG_HEARTBEAT_URL)"
SMTP_HOST="$(env_get SMTP_HOST)"; SMTP_PORT="$(env_get SMTP_PORT)"; SMTP_PORT="${SMTP_PORT:-587}"
SMTP_USER="$(env_get SMTP_USER)"; SMTP_PASS="$(env_get SMTP_PASS)"
MAIL_FROM="$(env_get MAIL_FROM)"; MAIL_FROM="${MAIL_FROM:-RepairDesk <no-reply@localhost>}"
SITE="$(env_get PUBLIC_WEB_URL)"; SITE="${SITE#https://}"; SITE="${SITE#http://}"; SITE="${SITE%%/*}"
DISK_PCT="$(env_get ALERT_DISK_PCT)"; DISK_PCT="${DISK_PCT:-80}"
MEM_MB="$(env_get ALERT_MEM_MB)"; MEM_MB="${MEM_MB:-100}"
SWAP_PCT="$(env_get ALERT_SWAP_PCT)"; SWAP_PCT="${SWAP_PCT:-60}"
CERT_DAYS="$(env_get ALERT_CERT_DAYS)"; CERT_DAYS="${CERT_DAYS:-14}"
HOST="$(hostname)"

send_mail() { # subject, body
  [[ -n "$ALERT_EMAIL" && -n "$SMTP_HOST" && -n "$SMTP_USER" ]] || { echo "no ALERT_EMAIL/SMTP settings: $1" >&2; return 1; }
  local from_addr; from_addr="$(sed -n 's/.*<\(.*\)>.*/\1/p' <<<"$MAIL_FROM")"; from_addr="${from_addr:-$MAIL_FROM}"
  local msg; msg="$(mktemp)"
  {
    printf 'From: %s\r\nTo: %s\r\nSubject: =?UTF-8?B?%s?=\r\nDate: %s\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n' \
      "$MAIL_FROM" "$ALERT_EMAIL" "$(printf '%s' "$1" | base64 -w0)" "$(date -R)"
    printf '%s\n\n-- \nWatchdog %s (%s)\n' "$2" "$HOST" "$(date '+%Y-%m-%d %H:%M %Z')"
  } > "$msg"
  # Credentials go through a file, never on the command line (other users could read them in the process list).
  local cfg; cfg="$(mktemp)"; chmod 600 "$cfg"
  printf 'user = "%s:%s"\n' "$SMTP_USER" "$SMTP_PASS" > "$cfg"
  curl -sS --max-time 30 --ssl-reqd "smtp://$SMTP_HOST:$SMTP_PORT" -K "$cfg" \
    --mail-from "$from_addr" --mail-rcpt "$ALERT_EMAIL" --upload-file "$msg"
  local rc=$?
  rm -f "$msg" "$cfg"
  return $rc
}

if [[ "${1:-}" == "--test" ]]; then
  send_mail "[RepairDesk] Test des alertes" "Ceci est un e-mail de test du watchdog du serveur $HOST. Si vous le lisez, les alertes fonctionnent." \
    && echo "Test email sent to $ALERT_EMAIL"
  exit $?
fi

# ---- checks: each problem is one line "key|message"
problems=()
add() { problems+=("$1|$2"); }

# Disk usage of the system disk and of the data disk
for mp in / /data; do
  mountpoint -q "$mp" || [[ "$mp" == / ]] || continue
  pct="$(df --output=pcent "$mp" | tail -1 | tr -dc '0-9')"
  [[ -n "$pct" && "$pct" -ge "$DISK_PCT" ]] && add "disk$mp" "Disque $mp plein à ${pct}% (seuil ${DISK_PCT}%). Agrandir le disque (README/guide, étape 11) ou faire de la place."
done

# Memory: little memory left AND swap heavily used = the machine is too small for the load
avail_mb="$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo)"
swap_total="$(awk '/SwapTotal/ {print $2}' /proc/meminfo)"; swap_free="$(awk '/SwapFree/ {print $2}' /proc/meminfo)"
swap_pct=0; [[ "${swap_total:-0}" -gt 0 ]] && swap_pct=$(( (swap_total - swap_free) * 100 / swap_total ))
if [[ "$avail_mb" -lt "$MEM_MB" && "$swap_pct" -ge "$SWAP_PCT" ]]; then
  add "memory" "Mémoire saturée : ${avail_mb} Mo libres, swap utilisé à ${swap_pct}%. L'application ralentit : agrandir la machine (vm_size)."
fi

# Containers: every long-running service must be running and, when it has a health check, healthy
if command -v docker >/dev/null; then
  cd "$APP_DIR" 2>/dev/null && while read -r svc; do
    [[ -z "$svc" ]] && continue
    st="$(docker compose ps -a --format '{{.State}} {{.Health}}' "$svc" 2>/dev/null | head -1)"
    case "$st" in
      "running healthy"|"running ") ;;
      "running starting") ;;
      *) add "svc-$svc" "Service « $svc » en panne (état : ${st:-absent}). Voir : docker compose logs --tail=100 $svc" ;;
    esac
  done < <(docker compose config --services 2>/dev/null | grep -vx -e migrate -e restore)
else
  add "docker" "Docker ne répond pas."
fi

# The public site answers (from the server itself, through Caddy) and its certificate is not about to expire
if [[ -n "$SITE" ]]; then
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 --resolve "$SITE:443:127.0.0.1" "https://$SITE/healthz" || true)"
  [[ "$code" == 200 ]] || add "site" "Le site https://$SITE/healthz ne répond pas correctement (code ${code:-aucun})."
  end="$(echo | timeout 15 openssl s_client -connect 127.0.0.1:443 -servername "$SITE" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)"
  if [[ -n "$end" ]]; then
    days=$(( ($(date -d "$end" +%s) - $(date +%s)) / 86400 ))
    [[ "$days" -lt "$CERT_DAYS" ]] && add "cert" "Le certificat HTTPS de $SITE expire dans $days jours (renouvellement automatique bloqué ?). Voir : docker compose logs caddy"
  fi
fi

# Pending reboot after security updates (kernel): not urgent, reminded at most every 6 hours
[[ -f /var/run/reboot-required ]] && add "reboot" "Des mises à jour de sécurité attendent un redémarrage du serveur (le soir : sudo reboot)."

# ---- alert on changes only
mkdir -p "$STATE_DIR"
now=$(date +%s)
active_keys=()
for p in "${problems[@]}"; do
  key="${p%%|*}"; msg="${p#*|}"; active_keys+=("$key")
  f="$STATE_DIR/$(tr '/' '_' <<<"$key")"
  if [[ ! -f "$f" ]] || (( now - $(stat -c %Y "$f") >= 21600 )); then
    if send_mail "[RepairDesk] PROBLÈME : $msg" "$msg"; then echo "$msg" > "$f"; fi
  fi
done
for f in "$STATE_DIR"/*; do
  [[ -f "$f" ]] || continue
  key="$(basename "$f" | tr '_' '/')"
  printf '%s\n' "${active_keys[@]}" | grep -qx -- "$key" && continue
  send_mail "[RepairDesk] Résolu : $(head -c 120 "$f")" "Le problème suivant est résolu :"$'\n'"$(cat "$f")" && rm -f "$f"
done

# Dead man's switch: an external service warns you when these pings stop (server down, timer broken)
if [[ -n "$HEARTBEAT" ]]; then
  if (( ${#problems[@]} )); then curl -fsS -m 10 -o /dev/null --data-raw "$(printf '%s\n' "${problems[@]}")" "$HEARTBEAT/fail" || true
  else curl -fsS -m 10 -o /dev/null "$HEARTBEAT" || true; fi
fi
(( ${#problems[@]} )) && printf 'PROBLEM: %s\n' "${problems[@]}" || echo "OK"
exit 0
