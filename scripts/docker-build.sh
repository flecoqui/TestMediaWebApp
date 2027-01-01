#!/bin/bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$script_dir/../src/MediaWebApp"
if ! docker info >/dev/null; then
    printf '%s\n' \
        "Docker is unavailable. Start Docker Desktop or the host Docker daemon before building." \
        "On Windows, enable Docker Desktop WSL integration for your Ubuntu distribution." \
        "If Docker works in WSL but not here, use Dev Containers: Rebuild and Reopen in Container." \
        "This dev container requires the host Docker socket; it does not start its own daemon." \
        "Then verify with: docker info" >&2
    exit 1
fi
bash "$script_dir/local-build.sh"
docker build -t mediawebapp-image:v1 .
