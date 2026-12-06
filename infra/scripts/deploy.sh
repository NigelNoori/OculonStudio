#!/usr/bin/env bash
# Called by GitHub Actions over SSH (or by hand). Updates the code, rebuilds, migrates, restarts.
set -euo pipefail
cd /opt/oculon
git fetch --depth=1 origin main && git reset --hard origin/main
cd infra
# Load POSTGRES_PASSWORD, DOMAIN and the rest of the settings for the steps below.
set -a; . ./.env; set +a
docker compose build web agents
# Migrations run against Postgres directly (not PgBouncer)
docker compose run --rm -e DATABASE_DIRECT_URL="postgresql://axion:${POSTGRES_PASSWORD}@postgres:5432/axion" web node packages/db/migrate.mjs
docker compose up -d --remove-orphans
sleep 8
curl -fsS "https://${DOMAIN}/api/health" || { echo "Health check failed"; docker compose logs --tail=80 web; exit 1; }
docker image prune -f
