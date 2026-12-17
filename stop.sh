#!/usr/bin/env bash
# Stop backend (8000) and frontend (3000) dev servers.
set -euo pipefail

PORTS=(8000 3000)

for port in "${PORTS[@]}"; do
  pids=$(lsof -ti "tcp:$port" -sTCP:LISTEN || true)
  if [ -z "$pids" ]; then
    echo "port $port: nothing running"
    continue
  fi
  echo "port $port: killing $pids"
  kill $pids 2>/dev/null || true
  sleep 1
  kill -9 $pids 2>/dev/null || true
done
