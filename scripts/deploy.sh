#!/bin/sh
# Builds the image and replaces the running container. Safe to run again after any change.
set -eu
cd "$(dirname "$0")/.."
PORT="${FLOWLOOM_PORT:-5173}"
DATA="${FLOWLOOM_HOME:-$HOME/.flowloom}"
mkdir -p "$DATA"

# Build first, so a broken change leaves the old container running.
podman build -t flowloom .
podman rm -f --ignore flowloom >/dev/null
# Published to this computer only. Other machines cannot reach it.
podman run -d --name flowloom --restart unless-stopped \
  --userns=keep-id:uid=1000,gid=1000 \
  -p "127.0.0.1:$PORT:5173" -v "$DATA:/data" flowloom >/dev/null

for _ in $(seq 1 30); do
  if curl -sf "http://localhost:$PORT/api/library" >/dev/null; then
    echo "Flowloom is running at http://localhost:$PORT"
    exit 0
  fi
  sleep 1
done
echo "Flowloom did not start. Logs:" >&2
podman logs --tail 30 flowloom >&2
exit 1
