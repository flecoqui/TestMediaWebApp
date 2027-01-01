#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$script_dir/.." && pwd)"
if ! docker info >/dev/null; then
    echo "Docker is unavailable. Start the Docker daemon before building the media server." >&2
    exit 1
fi
docker build -f "$root/src/mediaserver/Dockerfile" -t mediawebapp-mediaserver:v1 "$root"
