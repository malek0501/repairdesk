#!/usr/bin/env bash
# Install or update the app ON THE SERVER: downloads the latest published images, applies database migrations
# (the "migrate" job runs automatically before the API starts) and restarts what changed.
#   bash /opt/repairdesk/update.sh            # small server (1-2 GB RAM): uses docker-compose.small.yml
#   SMALL=0 bash /opt/repairdesk/update.sh    # 4 GB or more
set -euo pipefail
cd "${APP_DIR:-/opt/repairdesk}"

files=(-f docker-compose.yml)
[[ "${SMALL:-1}" == 1 && -f docker-compose.small.yml ]] && files+=(-f docker-compose.small.yml)

docker compose "${files[@]}" pull
docker compose "${files[@]}" up -d --no-build --remove-orphans --wait
docker compose "${files[@]}" ps --format 'table {{.Name}}\t{{.Status}}'
docker image prune -f >/dev/null   # old image versions take disk space
echo "Up to date."
