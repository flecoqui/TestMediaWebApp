#!/bin/bash
set -euo pipefail

exec docker run -d -p 8081:80 mediawebapp-image:v1
