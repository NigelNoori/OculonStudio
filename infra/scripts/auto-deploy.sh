#!/usr/bin/env bash
# Run by cron every 5 minutes as the deploy user. When main has a new commit, it runs deploy.sh.
# This replaces deploying over SSH from GitHub, so no SSH key has to be stored in GitHub.
#
# Install (as deploy):
#   ( crontab -l 2>/dev/null | grep -v auto-deploy.sh; echo "*/5 * * * * /opt/oculon/infra/scripts/auto-deploy.sh >> \$HOME/oculon-deploy.log 2>&1" ) | crontab -
set -euo pipefail
cd /opt/oculon

# Only one deploy at a time.
exec 9>/tmp/oculon-auto-deploy.lock
flock -n 9 || exit 0

git fetch -q --depth=1 origin main
target=$(git rev-parse origin/main)
state="$HOME/.oculon-last-deploy"

# Already deployed, or already tried this commit (a failed deploy isn't retried every 5 minutes).
[ "$target" = "$(cat "$state" 2>/dev/null || true)" ] && exit 0

echo "$(date -Is) deploying ${target:0:7}"
echo "$target" > "$state"
if /opt/oculon/infra/scripts/deploy.sh; then
  echo "$(date -Is) deployed ${target:0:7}"
else
  echo "$(date -Is) deploy of ${target:0:7} FAILED (fix, then run: rm ~/.oculon-last-deploy)"
  exit 1
fi
