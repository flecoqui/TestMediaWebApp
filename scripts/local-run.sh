#!/bin/bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../src/MediaWebApp"
exec http-server -c-1 ./build -a 0.0.0.0 -p 8080
