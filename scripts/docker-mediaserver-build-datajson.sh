#!/usr/bin/env bash
set -euo pipefail

base_url=${MEDIASERVER_PUBLIC_URL:-http://localhost:${MEDIASERVER_PORT:-8082}}
exec docker exec "${MEDIASERVER_NAME:-mediawebapp-mediaserver}" node /app/catalog.cjs "$base_url"
